import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const defaultCenter = [20, 0];

function hasCoordinates(location) {
  return location?.latitude !== null && location?.latitude !== undefined && location?.latitude !== '' &&
    location?.longitude !== null && location?.longitude !== undefined && location?.longitude !== '';
}

function hasValidCoordinates(location) {
  if (!hasCoordinates(location)) return false;
  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  return Number.isFinite(latitude) && Number.isFinite(longitude) &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

function pointFrom(location) {
  return [Number(location.latitude), Number(location.longitude)];
}

function markerIcon(inactive = false) {
  return L.divIcon({
    className: 'branch-map-marker-icon',
    html: `<span class="branch-map-pin${inactive ? ' branch-map-pin-inactive' : ''}"><i class="bi bi-geo-alt-fill"></i></span>`,
    iconSize: [36, 42],
    iconAnchor: [18, 40],
  });
}

function addressFromFeature(feature) {
  const place = feature?.properties || {};
  const street = [place.housenumber, place.street].filter(Boolean).join(' ');
  const locality = place.city || place.town || place.village || place.county;
  const parts = [place.name && place.name !== street ? place.name : '', street, place.postcode, locality, place.state, place.country]
    .map((part) => String(part || '').trim())
    .filter((part, index, list) => part && list.indexOf(part) === index);
  return parts.join(', ');
}

function placeIdFromFeature(feature) {
  const properties = feature?.properties || {};
  return properties.osm_id ? `${properties.osm_type || 'osm'}:${properties.osm_id}` : '';
}

function formatDistance(meters) {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

function formatDuration(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes ? `${hours} hr ${remainingMinutes} min` : `${hours} hr`;
}

function routeInstruction(step, branch) {
  const maneuver = step.maneuver || {};
  const modifier = String(maneuver.modifier || '').replace(/-/g, ' ');
  const street = String(step.name || '').trim();
  const ontoStreet = street ? ` onto ${street}` : '';
  if (maneuver.type === 'arrive') return `Arrive at ${branch.name}.`;
  if (maneuver.type === 'depart') return `Start${street ? ` on ${street}` : ''}.`;
  if (maneuver.type === 'roundabout' || maneuver.type === 'rotary') {
    const exit = maneuver.exit ? `, take exit ${maneuver.exit}` : '';
    return `At the roundabout${exit}${ontoStreet}.`;
  }
  const action = {
    turn: modifier ? `Turn ${modifier}` : 'Turn',
    fork: modifier ? `Keep ${modifier}` : 'Keep on the route',
    merge: modifier ? `Merge ${modifier}` : 'Merge',
    'end of road': modifier ? `At the end of the road, turn ${modifier}` : 'Continue at the end of the road',
    continue: modifier ? `Continue ${modifier}` : 'Continue',
    'new name': 'Continue',
    notification: 'Continue',
  }[maneuver.type] || 'Continue';
  return `${action}${ontoStreet}.`;
}

function createPopup(titleText, detailText = '') {
  const popup = document.createElement('div');
  popup.className = 'branch-map-popup';
  const title = document.createElement('strong');
  title.textContent = titleText;
  popup.append(title);
  if (detailText) {
    const detail = document.createElement('p');
    detail.textContent = detailText;
    popup.append(detail);
  }
  return popup;
}

function useBaseMap(containerRef, initialLocation, initialZoom = 2) {
  const mapRef = useRef(null);
  useEffect(() => {
    if (!containerRef.current) return undefined;
    const map = L.map(containerRef.current, {
      scrollWheelZoom: false,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
    })
      .setView(hasCoordinates(initialLocation) ? pointFrom(initialLocation) : defaultCenter, initialZoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    mapRef.current = map;
    const resize = window.setTimeout(() => map.invalidateSize(), 80);
    return () => {
      window.clearTimeout(resize);
      map.remove();
      mapRef.current = null;
    };
  }, []);
  return mapRef;
}

export function BranchLocationPicker({ value, onChange }) {
  const containerRef = useRef(null);
  const markerRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const lookupRequestRef = useRef(0);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [error, setError] = useState('');
  const mapRef = useBaseMap(containerRef, value, hasCoordinates(value) ? 14 : 2);

  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);

  async function resolveCoordinates(latitude, longitude, selectedFeature = null) {
    const requestId = ++lookupRequestRef.current;
    const map = mapRef.current;
    const point = [latitude, longitude];
    if (!markerRef.current && map) {
      markerRef.current = L.marker(point, { draggable: true, icon: markerIcon() }).addTo(map);
      markerRef.current.on('dragend', (event) => {
        const position = event.target.getLatLng();
        resolveCoordinates(position.lat, position.lng);
      });
    } else {
      markerRef.current?.setLatLng(point);
    }
    map?.setView(point, Math.max(map.getZoom(), 14));
    setResults([]);
    setError('');
    setLocationBusy(!selectedFeature);

    if (selectedFeature) {
      const label = addressFromFeature(selectedFeature);
      if (!label) {
        setError('That result has no readable address. Choose another result or click the map.');
        setLocationBusy(false);
        onChangeRef.current({ latitude, longitude, address: '', map_address: '', place_id: '' });
        return;
      }
      onChangeRef.current({
        latitude,
        longitude,
        address: label.slice(0, 500),
        map_address: label.slice(0, 500),
        place_id: placeIdFromFeature(selectedFeature),
      });
      setLocationBusy(false);
      return;
    }

    onChangeRef.current({ latitude, longitude, address: '', map_address: '', place_id: '' });
    try {
      const endpoint = new URL('https://photon.komoot.io/reverse');
      endpoint.searchParams.set('lat', latitude);
      endpoint.searchParams.set('lon', longitude);
      endpoint.searchParams.set('lang', 'en');
      const response = await fetch(endpoint);
      if (!response.ok) throw new Error('Address lookup is temporarily unavailable.');
      const payload = await response.json();
      if (requestId !== lookupRequestRef.current) return;
      const feature = payload.features?.[0];
      const label = addressFromFeature(feature);
      if (!label) throw new Error('No address was found for this location. Try moving the marker.');
      onChangeRef.current({
        latitude,
        longitude,
        address: label.slice(0, 500),
        map_address: label.slice(0, 500),
        place_id: placeIdFromFeature(feature),
      });
    } catch (lookupError) {
      if (requestId === lookupRequestRef.current) {
        setError(lookupError.message || 'The address could not be resolved. Please try again.');
      }
    } finally {
      if (requestId === lookupRequestRef.current) setLocationBusy(false);
    }
  }

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    const handleClick = (event) => resolveCoordinates(event.latlng.lat, event.latlng.lng);
    map.on('click', handleClick);
    return () => map.off('click', handleClick);
  }, [mapRef.current]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (hasCoordinates(value)) {
      const point = pointFrom(value);
      if (!markerRef.current) {
        markerRef.current = L.marker(point, { draggable: true, icon: markerIcon() }).addTo(map);
        markerRef.current.on('dragend', (event) => {
          const position = event.target.getLatLng();
          resolveCoordinates(position.lat, position.lng);
        });
      } else {
        markerRef.current.setLatLng(point);
      }
    } else if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }
  }, [value?.latitude, value?.longitude]);

  async function searchLocations(event) {
    event.preventDefault();
    const term = query.trim();
    if (term.length < 3) {
      setError('Enter at least 3 characters to search for an address.');
      return;
    }
    setSearchBusy(true);
    setError('');
    try {
      const endpoint = new URL('https://photon.komoot.io/api/');
      endpoint.searchParams.set('q', term);
      endpoint.searchParams.set('limit', '5');
      endpoint.searchParams.set('lang', 'en');
      const response = await fetch(endpoint);
      if (!response.ok) throw new Error('Address search is temporarily unavailable.');
      const payload = await response.json();
      setResults(payload.features || []);
      if (!payload.features?.length) setError('No matching addresses found. Try a nearby street or place name.');
    } catch (searchError) {
      setError(searchError.message || 'Address search is temporarily unavailable.');
    } finally {
      setSearchBusy(false);
    }
  }

  function clearLocation() {
    lookupRequestRef.current += 1;
    markerRef.current?.remove();
    markerRef.current = null;
    mapRef.current?.setView(defaultCenter, 2);
    onChangeRef.current({ latitude: '', longitude: '', address: '', map_address: '', place_id: '' });
    setResults([]);
    setError('');
    setLocationBusy(false);
  }

  return <div className="branch-location-picker">
    <div className="input-group mb-2">
      <input className="form-control" type="search" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
        if (event.key === 'Enter') searchLocations(event);
      }} placeholder="Search a street, area, or address" aria-label="Search branch address" />
      <button className="btn btn-outline-green" type="button" onClick={searchLocations} disabled={searchBusy}>
        {searchBusy ? <span className="spinner-border spinner-border-sm" role="status" aria-label="Searching" /> : <><i className="bi bi-search me-1" />Search</>}
      </button>
    </div>
    {results.length > 0 && <div className="branch-location-results" role="listbox" aria-label="Address search results">
      {results.map((feature, index) => {
        const label = addressFromFeature(feature);
        return <button type="button" role="option" aria-selected="false" className="branch-location-result" key={`${placeIdFromFeature(feature)}-${index}`} onClick={() => {
          const [longitude, latitude] = feature.geometry.coordinates;
          resolveCoordinates(latitude, longitude, feature);
        }}><i className="bi bi-geo-alt" /><span>{label || 'Unnamed place'}</span></button>;
      })}
    </div>}
    <div className="branch-location-map" ref={containerRef} aria-label="Branch location map" />
    <div className="d-flex justify-content-between align-items-center gap-2 mt-2">
      <small className="text-muted">{locationBusy ? 'Looking up address…' : hasCoordinates(value) ? `${Number(value.latitude).toFixed(6)}, ${Number(value.longitude).toFixed(6)}` : 'Search for an address or click the map to place a marker.'}</small>
      <button className="btn btn-sm btn-outline-secondary" type="button" onClick={clearLocation} disabled={!hasCoordinates(value) && !value?.map_address}>Clear location</button>
    </div>
    {error && <div className="invalid-feedback d-block mt-2" role="alert">{error}</div>}
    <small className="branch-map-attribution">Address search by <a href="https://photon.komoot.io/" target="_blank" rel="noreferrer">Photon</a>. Map data &copy; OpenStreetMap contributors.</small>
  </div>;
}

function buildPopup(branch, onOpen, onGetDirections) {
  const content = document.createElement('div');
  content.className = 'branch-map-popup';
  const title = document.createElement('strong');
  title.textContent = branch.name;
  content.append(title);
  const address = document.createElement('p');
  address.textContent = branch.map_address || branch.address || 'Address not provided';
  content.append(address);
  const phone = document.createElement('p');
  phone.textContent = branch.phone || 'Contact number not provided';
  content.append(phone);
  const status = document.createElement('p');
  status.textContent = `Status: ${branch.is_active ? 'Active' : 'Inactive'}`;
  content.append(status);
  const actions = document.createElement('div');
  actions.className = 'branch-map-popup-actions';
  const directions = document.createElement('button');
  directions.type = 'button';
  directions.textContent = 'Get directions';
  directions.addEventListener('click', () => onGetDirections?.(branch.id));
  actions.append(directions);
  if (onOpen) {
    const details = document.createElement('button');
    details.type = 'button';
    details.textContent = 'Edit details';
    details.addEventListener('click', () => onOpen(branch));
    actions.append(details);
  }
  content.append(actions);
  return content;
}

export function BranchMapDashboard({ branches, onOpenBranch, onGetDirections }) {
  const containerRef = useRef(null);
  const layerRef = useRef(null);
  const onOpenBranchRef = useRef(onOpenBranch);
  const onGetDirectionsRef = useRef(onGetDirections);
  const mapRef = useBaseMap(containerRef, null, 2);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const query = search.trim().toLowerCase();
  const visibleBranches = branches.filter((branch) => {
    const matchesSearch = !query || [branch.name, branch.address, branch.map_address, branch.phone]
      .some((value) => String(value || '').toLowerCase().includes(query));
    const matchesStatus = statusFilter === 'all' ||
      (statusFilter === 'active' ? branch.is_active : !branch.is_active);
    return matchesSearch && matchesStatus;
  });
  const mappedBranches = visibleBranches.filter((branch) => hasCoordinates(branch) &&
    Number.isFinite(Number(branch.latitude)) && Number.isFinite(Number(branch.longitude)));
  const markerSignature = mappedBranches.map((branch) => `${branch.id}:${branch.latitude}:${branch.longitude}:${branch.is_active}`).join('|');

  useEffect(() => { onOpenBranchRef.current = onOpenBranch; }, [onOpenBranch]);
  useEffect(() => { onGetDirectionsRef.current = onGetDirections; }, [onGetDirections]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    const layer = L.layerGroup().addTo(map);
    layerRef.current = layer;
    return () => {
      map.removeLayer(layer);
      layerRef.current = null;
    };
  }, [mapRef.current]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const points = [];
    for (const branch of mappedBranches) {
      const point = pointFrom(branch);
      points.push(point);
      L.marker(point, { icon: markerIcon(!branch.is_active) })
        .bindPopup(buildPopup(
          branch,
          onOpenBranchRef.current ? (selectedBranch) => onOpenBranchRef.current(selectedBranch) : null,
          onGetDirectionsRef.current ? (branchId) => onGetDirectionsRef.current(branchId) : null,
        ))
        .addTo(layer);
    }
    if (points.length === 1) map.setView(points[0], 13);
    else if (points.length > 1) map.fitBounds(points, { padding: [28, 28], maxZoom: 13 });
    else map.setView(defaultCenter, 2);
  }, [markerSignature]);

  return <section className="branch-map-dashboard">
    <div className="branch-map-heading"><div><span className="eyebrow">SHELTER LOCATIONS</span><h2>Branch map</h2><p>Search branches, filter by status, and open a marker for contact details or directions.</p></div>
      <div className="branch-map-filters">
        <input className="form-control" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search branches" aria-label="Search branches on map" />
        <select className="form-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter branches by status">
          <option value="active">Active branches</option><option value="inactive">Inactive branches</option><option value="all">All branches</option>
        </select>
      </div>
    </div>
    <div className="branch-map-dashboard-canvas" ref={containerRef} aria-label="Map of branches" />
    <p className="branch-map-count" aria-live="polite">{mappedBranches.length} mapped of {visibleBranches.length} matching branches. Branches without saved coordinates can be located with Edit details.</p>
    {!visibleBranches.length && <p className="text-muted mb-0">No branches match the selected search and status.</p>}
  </section>;
}

export function BranchDirections({ branch, onBack }) {
  const containerRef = useRef(null);
  const routeRequestRef = useRef(null);
  const searchRequestRef = useRef(0);
  const searchControllerRef = useRef(null);
  const geolocationRequestRef = useRef(0);
  const mapRef = useBaseMap(containerRef, branch, 12);
  const [startText, setStartText] = useState('');
  const [startLocation, setStartLocation] = useState(null);
  const [searchResults, setSearchResults] = useState([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [routeMode, setRouteMode] = useState('driving');
  const [route, setRoute] = useState(null);
  const [routeBusy, setRouteBusy] = useState(false);
  const [error, setError] = useState('');
  const destinationValid = hasValidCoordinates(branch);

  useEffect(() => () => {
    routeRequestRef.current?.abort();
    searchControllerRef.current?.abort();
    searchRequestRef.current += 1;
    geolocationRequestRef.current += 1;
  }, []);

  function cancelRouteRequest() {
    routeRequestRef.current?.abort();
    routeRequestRef.current = null;
    setRouteBusy(false);
  }

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !branch) return undefined;
    const layers = L.layerGroup().addTo(map);
    const points = [];
    if (destinationValid) {
      const destinationPoint = pointFrom(branch);
      points.push(destinationPoint);
      L.marker(destinationPoint, { icon: markerIcon(), title: branch.name })
        .bindPopup(createPopup(branch.name, branch.map_address || branch.address || 'Branch address not provided'))
        .addTo(layers);
    }
    if (hasValidCoordinates(startLocation)) {
      const startPoint = pointFrom(startLocation);
      points.push(startPoint);
      L.marker(startPoint, {
        title: 'Starting location',
        icon: L.divIcon({
          className: 'branch-route-start-marker',
          html: '<span class="branch-route-start-pin"><i class="bi bi-person-fill"></i></span>',
          iconSize: [34, 40],
          iconAnchor: [17, 38],
        }),
      }).bindPopup(createPopup('Starting location', startLocation.label)).addTo(layers);
    }
    if (route?.geometry?.coordinates?.length > 1) {
      const routePoints = route.geometry.coordinates.map(([longitude, latitude]) => [latitude, longitude]);
      L.polyline(routePoints, { color: '#356d49', weight: 6, opacity: 0.88, lineCap: 'round', lineJoin: 'round' }).addTo(layers);
      if (routePoints.length) map.fitBounds(L.latLngBounds(routePoints), { padding: [35, 35], maxZoom: 16 });
    } else if (points.length > 1) {
      map.fitBounds(L.latLngBounds(points), { padding: [35, 35], maxZoom: 15 });
    } else if (points.length === 1) {
      map.setView(points[0], 14);
    }
    return () => map.removeLayer(layers);
  }, [
    branch?.id,
    branch?.latitude,
    branch?.longitude,
    branch?.name,
    branch?.map_address,
    branch?.address,
    destinationValid,
    startLocation?.latitude,
    startLocation?.longitude,
    startLocation?.label,
    route,
  ]);

  function updateStartText(value) {
    geolocationRequestRef.current += 1;
    cancelRouteRequest();
    setLocationBusy(false);
    setStartText(value);
    setStartLocation(null);
    setSearchResults([]);
    setRoute(null);
    setError('');
  }

  async function searchStartingLocations(event) {
    event.preventDefault();
    const query = startText.trim();
    if (query.length < 3) {
      setError('Enter at least 3 characters for your starting location.');
      return;
    }
    cancelRouteRequest();
    searchControllerRef.current?.abort();
    const controller = new AbortController();
    searchControllerRef.current = controller;
    const requestId = ++searchRequestRef.current;
    setSearchBusy(true);
    setError('');
    try {
      const endpoint = new URL('https://photon.komoot.io/api/');
      endpoint.searchParams.set('q', query);
      endpoint.searchParams.set('limit', '5');
      endpoint.searchParams.set('lang', 'en');
      const response = await fetch(endpoint, { signal: controller.signal });
      if (!response.ok) throw new Error('Starting location search is temporarily unavailable.');
      const payload = await response.json();
      if (requestId !== searchRequestRef.current) return;
      const validResults = (payload.features || []).filter((feature) => {
        const [longitude, latitude] = feature.geometry?.coordinates || [];
        return hasValidCoordinates({ latitude, longitude }) && addressFromFeature(feature);
      });
      setSearchResults(validResults);
      if (!validResults.length) setError('No valid locations were found. Try a nearby street or place name.');
    } catch (searchError) {
      if (searchError.name !== 'AbortError' && requestId === searchRequestRef.current) {
        setError(searchError instanceof TypeError
          ? 'Starting location search could not be reached. Check your connection and try again.'
          : searchError.message || 'Starting location search is temporarily unavailable.');
      }
    } finally {
      if (requestId === searchRequestRef.current) setSearchBusy(false);
    }
  }

  function chooseStartingLocation(feature) {
    const [longitude, latitude] = feature.geometry.coordinates.map(Number);
    if (!hasValidCoordinates({ latitude, longitude })) {
      setError('That result does not have valid coordinates. Choose another location.');
      return;
    }
    const label = addressFromFeature(feature);
    if (!label) {
      setError('That result has no readable address. Choose another location.');
      return;
    }
    geolocationRequestRef.current += 1;
    cancelRouteRequest();
    setLocationBusy(false);
    setStartLocation({ latitude, longitude, label });
    setStartText(label);
    setSearchResults([]);
    setRoute(null);
    setError('');
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      setError('Location access is not available in this browser.');
      return;
    }
    const requestId = ++geolocationRequestRef.current;
    cancelRouteRequest();
    searchControllerRef.current?.abort();
    searchRequestRef.current += 1;
    setSearchResults([]);
    setSearchBusy(false);
    setLocationBusy(true);
    setError('');
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      if (requestId !== geolocationRequestRef.current) return;
      const location = { latitude: coords.latitude, longitude: coords.longitude };
      if (!hasValidCoordinates(location)) {
        setLocationBusy(false);
        setError('Your current location could not be read. Enter a starting address instead.');
        return;
      }
      let label = `Current location (${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)})`;
      try {
        const endpoint = new URL('https://photon.komoot.io/reverse');
        endpoint.searchParams.set('lat', coords.latitude);
        endpoint.searchParams.set('lon', coords.longitude);
        endpoint.searchParams.set('lang', 'en');
        const response = await fetch(endpoint);
        if (response.ok) {
          const payload = await response.json();
          const address = addressFromFeature(payload.features?.[0]);
          if (address) label = `Current location · ${address}`;
        }
      } catch {
        // The coordinates are enough to route even if reverse geocoding is unavailable.
      }
      if (requestId !== geolocationRequestRef.current) return;
      setStartLocation({ ...location, label });
      setStartText(label);
      setRoute(null);
      setLocationBusy(false);
    }, (geoError) => {
      if (requestId !== geolocationRequestRef.current) return;
      const message = geoError.code === geoError.PERMISSION_DENIED
        ? 'Location permission was denied. Enter your starting address to continue.'
        : geoError.code === geoError.POSITION_UNAVAILABLE
          ? 'Your current location is unavailable. Enter your starting address instead.'
          : 'Location lookup timed out. Try again or enter your starting address.';
      setLocationBusy(false);
      setError(message);
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }

  async function calculateRoute(event) {
    event.preventDefault();
    if (!destinationValid) {
      setError('This branch does not have a saved map location yet.');
      return;
    }
    if (!hasValidCoordinates(startLocation)) {
      setError('Search for a starting address and choose a result, or use your current location.');
      return;
    }
    routeRequestRef.current?.abort();
    const controller = new AbortController();
    routeRequestRef.current = controller;
    setRouteBusy(true);
    setError('');
    setRoute(null);
    try {
      const isWalking = routeMode === 'walking';
      const servicePath = isWalking
        ? 'routed-foot/route/v1/foot'
        : 'routed-car/route/v1/driving';
      const coordinates = `${startLocation.longitude},${startLocation.latitude};${branch.longitude},${branch.latitude}`;
      const endpoint = new URL(`${servicePath}/${coordinates}`, 'https://routing.openstreetmap.de/');
      endpoint.searchParams.set('overview', 'full');
      endpoint.searchParams.set('geometries', 'geojson');
      endpoint.searchParams.set('steps', 'true');
      endpoint.searchParams.set('alternatives', 'false');
      const response = await fetch(endpoint, { signal: controller.signal });
      if (!response.ok) throw new Error('The routing service is temporarily unavailable. Please try again later.');
      const payload = await response.json();
      const result = payload.code === 'Ok' ? payload.routes?.[0] : null;
      if (!result?.geometry?.coordinates?.length || !result.legs?.length) {
        throw new Error(payload.code === 'NoRoute'
          ? 'No route was found between these locations. Try another starting point or travel mode.'
          : 'A route could not be calculated. Check the locations and try again.');
      }
      setRoute(result);
    } catch (routeError) {
      if (routeError.name !== 'AbortError') {
        setError(routeError instanceof TypeError || routeError instanceof SyntaxError
          ? 'The routing service could not be reached. Check your connection and try again.'
          : routeError.message || 'The route could not be calculated. Please try again.');
      }
    } finally {
      if (routeRequestRef.current === controller) {
        routeRequestRef.current = null;
        setRouteBusy(false);
      }
    }
  }

  function clearRoute() {
    cancelRouteRequest();
    setRoute(null);
    setError('');
  }

  if (!branch) {
    return <section className="container page-section"><button className="back-link mb-4" type="button" onClick={onBack}><i className="bi bi-arrow-left me-2" />Back</button><div className="alert alert-warning" role="status">This branch is unavailable or no longer active.</div></section>;
  }

  const routeSteps = route?.legs?.flatMap((leg) => leg.steps || []) || [];
  return <section className="container page-section branch-directions-page">
    <button className="back-link mb-4" type="button" onClick={onBack}><i className="bi bi-arrow-left me-2" />Back</button>
    <div className="page-title"><div><span className="eyebrow">IN-APP NAVIGATION</span><h1>Directions to {branch.name}</h1><p>Plan a route to this shelter without leaving Happy Tails.</p></div></div>
    <div className="branch-directions-layout">
      <aside className="branch-directions-panel">
        <div className="branch-directions-destination">
          <span className="eyebrow">DESTINATION</span>
          <h2>{branch.name}</h2>
          <p><i className="bi bi-geo-alt me-2" />{branch.map_address || branch.address || 'Branch address not provided'}</p>
          {branch.phone && <p><i className="bi bi-telephone me-2" />{branch.phone}</p>}
          {branch.email && <p><i className="bi bi-envelope me-2" />{branch.email}</p>}
        </div>
        <form className="branch-directions-form" onSubmit={calculateRoute}>
          <label className="form-label" htmlFor="directions-start">Starting location</label>
          <div className="input-group">
            <input id="directions-start" className="form-control" value={startText} onChange={(event) => updateStartText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') searchStartingLocations(event); }} placeholder="Enter an address or place" autoComplete="off" />
            <button type="button" className="btn btn-outline-green" onClick={searchStartingLocations} disabled={searchBusy || locationBusy || routeBusy}>{searchBusy ? <span className="spinner-border spinner-border-sm" role="status" aria-label="Searching" /> : <i className="bi bi-search" aria-hidden="true" />}<span className="visually-hidden">Search starting location</span></button>
          </div>
          <button type="button" className="btn btn-link btn-sm px-0 mt-1" onClick={useCurrentLocation} disabled={locationBusy || searchBusy || routeBusy}><i className="bi bi-crosshair me-1" />{locationBusy ? 'Getting your location…' : 'Use my current location'}</button>
          <small className="d-block text-muted">Location search and route calculation use OpenStreetMap services. Your route is displayed here and is not saved to your account.</small>
          {searchResults.length > 0 && <div className="branch-location-results branch-directions-results" role="listbox" aria-label="Starting location search results">
            {searchResults.map((feature, index) => {
              const label = addressFromFeature(feature);
              return <button type="button" role="option" aria-selected="false" className="branch-location-result" key={`${placeIdFromFeature(feature)}-${index}`} onClick={() => chooseStartingLocation(feature)}><i className="bi bi-geo-alt" /><span>{label}</span></button>;
            })}
          </div>}
          <div className="mt-3"><label className="form-label" htmlFor="directions-mode">Travel mode</label><select id="directions-mode" className="form-select" value={routeMode} onChange={(event) => { cancelRouteRequest(); setRouteMode(event.target.value); setRoute(null); setError(''); }}><option value="driving">Driving</option><option value="walking">Walking</option></select></div>
          {!destinationValid && <div className="invalid-feedback d-block mt-2">This branch has no valid coordinates. Contact an administrator to update its map location.</div>}
          {error && <div className="alert alert-danger mt-3 mb-0 py-2" role="alert">{error}</div>}
          <div className="d-flex flex-wrap gap-2 mt-3">
            <button type="submit" className="btn btn-green rounded-pill" disabled={routeBusy || !destinationValid || !hasValidCoordinates(startLocation)}>{routeBusy ? <><span className="spinner-border spinner-border-sm me-2" role="status" />Calculating…</> : 'Get directions'}</button>
            <button type="button" className="btn btn-outline-secondary rounded-pill" onClick={clearRoute} disabled={!route && !routeBusy}>Clear route</button>
          </div>
        </form>
        {route && <div className="branch-route-summary" aria-live="polite">
          <div><span>Distance</span><strong>{formatDistance(route.distance)}</strong></div>
          <div><span>Estimated time</span><strong>{formatDuration(route.duration)}</strong></div>
          <small>Estimate from OpenStreetMap routing data; actual travel times may vary.</small>
        </div>}
      </aside>
      <div className="branch-directions-map-panel">
        <div className="branch-directions-map" ref={containerRef} aria-label={`Map and route to ${branch.name}`} />
        <small className="branch-map-attribution">Map data &copy; OpenStreetMap contributors. Routes provided by OSRM.</small>
      </div>
    </div>
    {route && <section className="branch-route-instructions" aria-label="Turn-by-turn directions">
      <div className="d-flex justify-content-between align-items-center gap-3"><div><span className="eyebrow">ROUTE STEPS</span><h2>Turn-by-turn directions</h2></div><span className="branch-route-mode"><i className={`bi ${routeMode === 'walking' ? 'bi-person' : 'bi-car-front'}`} />{routeMode === 'walking' ? 'Walking' : 'Driving'}</span></div>
      {routeSteps.length ? <ol>{routeSteps.map((step, index) => <li key={`${index}-${step.name || step.maneuver?.type || 'step'}`}><span className="branch-route-step-icon"><i className={`bi ${step.maneuver?.type === 'arrive' ? 'bi-flag-fill' : step.maneuver?.type === 'depart' ? 'bi-signpost-split' : 'bi-arrow-up-right'}`} /></span><div><strong>{routeInstruction(step, branch)}</strong><small>{formatDistance(step.distance)} · {formatDuration(step.duration)}</small></div></li>)}</ol> : <p className="text-muted mb-0">Turn-by-turn steps are unavailable for this route.</p>}
    </section>}
  </section>;
}
