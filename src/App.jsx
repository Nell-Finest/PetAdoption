import { cloneElement, createContext, lazy, Suspense, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from 'bootstrap';
import AnalyticsDashboard from './AnalyticsDashboard.jsx';
import { API_URL, api, photoUrl, setCsrfToken } from './api.js';
import { downloadApplicationPdf, downloadRehomingPdf } from './pdfDocuments.js';

const BranchLocationPicker = lazy(() => import('./BranchMaps.jsx').then((module) => ({ default: module.BranchLocationPicker })));
const BranchMapDashboard = lazy(() => import('./BranchMaps.jsx').then((module) => ({ default: module.BranchMapDashboard })));
const BranchDirections = lazy(() => import('./BranchMaps.jsx').then((module) => ({ default: module.BranchDirections })));

const fallbackPhoto = 'https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=900&q=85';
const blankPet = { name: '', type: 'Dog', breed: '', age_months: '3', gender: 'Female', size: 'Small', color: '', description: '', health_info: '', status: 'Available' };
const pendingVerificationEmailKey = 'happy-tails-pending-verification-email';
const verificationCooldownKey = 'happy-tails-verification-resend-at';
const verificationPurposeKey = 'happy-tails-verification-purpose';
const countryCodes = [
  ['Afghanistan', '+93'], ['Algeria', '+213'], ['Argentina', '+54'], ['Australia', '+61'],
  ['Austria', '+43'], ['Bangladesh', '+880'], ['Belgium', '+32'], ['Brazil', '+55'],
  ['Cambodia', '+855'], ['Canada / United States', '+1'], ['China', '+86'], ['Colombia', '+57'],
  ['Denmark', '+45'], ['Egypt', '+20'], ['Finland', '+358'], ['France', '+33'],
  ['Germany', '+49'], ['Ghana', '+233'], ['Greece', '+30'], ['Hong Kong', '+852'],
  ['India', '+91'], ['Indonesia', '+62'], ['Iran', '+98'], ['Iraq', '+964'],
  ['Ireland', '+353'], ['Israel', '+972'], ['Italy', '+39'], ['Japan', '+81'],
  ['Kenya', '+254'], ['Kuwait', '+965'], ['Laos', '+856'], ['Macau', '+853'],
  ['Malaysia', '+60'], ['Mexico', '+52'], ['Nepal', '+977'], ['Netherlands', '+31'],
  ['New Zealand', '+64'], ['Nigeria', '+234'], ['Norway', '+47'], ['Oman', '+968'],
  ['Pakistan', '+92'], ['Peru', '+51'], ['Philippines', '+63'], ['Poland', '+48'],
  ['Portugal', '+351'], ['Qatar', '+974'], ['Russia', '+7'], ['Saudi Arabia', '+966'],
  ['Singapore', '+65'], ['South Africa', '+27'], ['South Korea', '+82'], ['Spain', '+34'],
  ['Sri Lanka', '+94'], ['Sweden', '+46'], ['Switzerland', '+41'], ['Taiwan', '+886'],
  ['Thailand', '+66'], ['Turkey', '+90'], ['United Arab Emirates', '+971'],
  ['United Kingdom', '+44'], ['Vietnam', '+84'],
];
const FormValidationContext = createContext(null);

function findPageSize() {
  const width = window.innerWidth;
  if (width >= 992) return 12;
  if (width >= 576) return 6;
  return 4;
}

function branchDirectionsMatch(pathname = window.location.pathname) {
  const match = pathname.match(/^(.*)\/branch-directions\/(\d+)\/?$/);
  return match ? { basePath: match[1], branchId: match[2] } : null;
}

function applicationBasePath(pathname = window.location.pathname) {
  const directions = branchDirectionsMatch(pathname);
  if (directions) return directions.basePath;
  return pathname.replace(/\/+$/, '');
}

function branchDirectionsPath(branchId) {
  return `${applicationBasePath()}/branch-directions/${branchId}`;
}

function getFieldError(field) {
  const label = field.labels?.[0]?.textContent?.trim() || field.getAttribute('aria-label') || 'This field';
  const { validity } = field;
  const isRegistration = Boolean(field.form?.elements.namedItem('confirm_password'));
  if (validity.valueMissing) {
    if (field.name === 'full_name') return 'Please enter your full name.';
    if (field.name === 'email') return 'Please enter your email address.';
    if (field.name === 'phone') return 'Please enter your contact number.';
    if (field.name === 'password') return isRegistration ? 'Please create a password.' : 'Please enter your password.';
    if (field.name === 'confirm_password') return 'Please confirm your password.';
    if (field.name === 'phone_country_code') return 'Please choose your country code.';
    if (field.name === 'terms_accepted') return 'Please accept the Terms and Conditions to create your account.';
    return `${label} is required.`;
  }
  if (validity.typeMismatch && field.type === 'email') return 'Please enter a valid email address.';
  if (validity.patternMismatch && field.type === 'tel') return 'Please enter a valid contact number.';
  if (validity.tooShort && field.name === 'password' && isRegistration) return 'Your password does not meet the required security requirements.';
  if (validity.tooShort) return `${label} must be at least ${field.minLength} characters.`;
  if (validity.tooLong) return `${label} must be no more than ${field.maxLength} characters.`;
  if (validity.rangeUnderflow) return `Enter a value of at least ${field.min}.`;
  if (validity.rangeOverflow) return `Enter a value no greater than ${field.max}.`;
  if (validity.badInput) return `Enter a valid ${label.toLowerCase()}.`;
  return `Check the ${label.toLowerCase()} and try again.`;
}

function getSubmitError(error, form) {
  const rawMessage = error?.error || error?.message || '';
  const normalized = rawMessage.trim().toLowerCase();
  const friendlyMessages = [
    ['invalid email or password', 'The email or password is incorrect. Please try again.'],
    ['verify your email address before signing in', 'Please verify your email address before signing in.'],
    ['this account has been deactivated', 'This account is currently inactive. Contact an administrator for help.'],
    ['already registered', 'An account with this email already exists. Sign in or use a different email.'],
    ['password confirmation does not match', 'Your passwords do not match.'],
    ['password must be between', 'Your password does not meet the required security requirements.'],
    ['enter a valid email address', 'Please enter a valid email address.'],
    ['valid contact number', 'Please enter a valid contact number, including your country code.'],
    ['terms and conditions', 'Please accept the Terms and Conditions to create an account.'],
    ['too many verification requests', 'Too many attempts. Please wait before requesting another code.'],
    ['could not send the verification email', 'We could not send the verification email. Please try again later.'],
    ['email verification delivery is not configured', 'Email verification is not configured. Please contact the system administrator.'],
    ['choose a deletion reason', 'Choose a deletion reason and provide an explanation when selecting Other.'],
    ['cannot be restored', 'This record cannot be restored because an active pet submission now uses the same name and type.'],
    ['no longer available for applications', 'This pet is no longer available for applications.'],
  ];
  const message = friendlyMessages.find(([fragment]) => normalized.includes(fragment))?.[1]
    || (error?.status >= 500
      ? 'The service is temporarily unavailable. Please try again.'
      : rawMessage || 'The request could not be completed. Please try again.');
  const reference = error?.status >= 500 && error.requestId ? ` Reference: ${error.requestId}.` : '';
  const fields = form?.elements;
  const fieldFor = (names) => names.find((name) => fields?.namedItem(name));
  let candidates = [];

  if (/invalid email or password|credentials/.test(normalized)) candidates = ['confirm_password','password','current_password','new_password'];
  else if (/email|registered|verification code/.test(normalized)) candidates = ['email','new_email','applicant_email'];
  else if (/duplicate|already exists/.test(normalized)) candidates = ['name','full_name'];
  else if (/new password/.test(normalized)) candidates = ['new_password'];
  else if (/current password/.test(normalized)) candidates = ['current_password'];
  else if (/password confirmation|confirm password/.test(normalized)) candidates = ['confirm_password'];
  else if (/password|credentials|sign in/.test(normalized)) candidates = ['confirm_password','password','current_password','new_password'];
  else if (/contact number|phone/.test(normalized)) candidates = ['phone','applicant_phone'];
  else if (/deletion reason/.test(normalized)) candidates = ['reason','explanation'];
  else if (/branch/.test(normalized)) candidates = ['branch_id','preferred_branch_id'];
  else if (/title/.test(normalized)) candidates = ['title'];
  else if (/terms and conditions|agree to the adoption terms/.test(normalized)) candidates = ['terms_accepted'];
  else if (/full name|name is required/.test(normalized)) candidates = ['full_name','applicant_full_name','name'];
  else if (/age/.test(normalized)) candidates = ['age_months','applicant_age'];
  else if (/date/.test(normalized)) candidates = ['record_date','next_due_date'];
  else if (/address/.test(normalized)) candidates = ['address','applicant_address'];
  else if (/housing|residence/.test(normalized)) candidates = ['housing_type','home_ownership'];
  else if (/household/.test(normalized)) candidates = ['household_members','household_agrees'];
  else if (/caregiver/.test(normalized)) candidates = ['caregiver_name'];
  else if (/reason/.test(normalized)) candidates = ['reason_for_pet','reason','rehoming_reason'];
  else if (/document|valid_id/.test(normalized)) candidates = ['valid_id','proof_of_address','home_photo'];
  else if (/pet type|gender|size|status/.test(normalized)) candidates = ['type','gender','size','status'];
  else if (/photo|image/.test(normalized)) candidates = ['photo','photos[]','valid_id'];
  const field = fieldFor(candidates);
  return { message: `${message}${reference}`, field };
}

function splitPhoneNumber(phone = '') {
  const value = phone.trim();
  const matched = countryCodes
    .map(([, code]) => code)
    .sort((a, b) => b.length - a.length)
    .find((code) => value.startsWith(code));
  return matched
    ? { countryCode: matched, nationalNumber: value.slice(matched.length).trim() }
    : { countryCode: '', nationalNumber: value };
}

function addCountryCode(data) {
  const phone = data.phone?.trim();
  const nationalNumber =
    data.phone_country_code === '+63' && phone?.startsWith('09')
      ? phone.slice(1)
      : phone;
  data.phone = nationalNumber ? `${data.phone_country_code} ${nationalNumber}` : '';
  delete data.phone_country_code;
  return data;
}

function ValidatedForm({ children, onSubmit, ...props }) {
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const context = {
    errors,
    setFieldError(name, message) {
      setErrors((current) => ({ ...current, [name]: message }));
      setFormError('');
    },
    validateField(field) {
      if (!field.name) return;
      if (field.validity.valid) return;
      setErrors((current) => ({
        ...current,
        [field.name]: getFieldError(field),
      }));
    },
    clearField(field) {
      setFormError('');
      if (!field.name || !errors[field.name]) return;
      setErrors((current) => ({
        ...current,
        [field.name]: field.validity.valid ? '' : getFieldError(field),
      }));
    },
    clearError(name) {
      setErrors((current) => {
        if (!current[name]) return current;
        const next = { ...current };
        delete next[name];
        return next;
      });
    },
  };

  async function handleSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const invalidFields = Array.from(form.elements)
      .filter((field) => field.willValidate && !field.validity.valid);
    if (invalidFields.length) {
      const nextErrors = {};
      invalidFields.forEach((field) => {
        if (field.name) nextErrors[field.name] = getFieldError(field);
      });
      setErrors(nextErrors);
      invalidFields[0].focus();
      return;
    }
    const confirmation = form.elements.namedItem('confirm_password');
    const password = form.elements.namedItem('password');
    if (confirmation && password && confirmation.value !== password.value) {
      setErrors({ confirm_password: 'Your passwords do not match.' });
      confirmation.focus();
      return;
    }
    setErrors({});
    setFormError('');
    try {
      await onSubmit(event);
    } catch (error) {
      const details = getSubmitError(error, form);
      if (details.field) {
        setErrors({ [details.field]: details.message });
        form.elements.namedItem(details.field)?.focus();
      } else {
        setFormError(details.message);
      }
    }
  }

  return (
    <FormValidationContext.Provider value={context}>
      <form {...props} noValidate onSubmit={handleSubmit}>
        {formError && <div className="alert alert-danger form-submit-error" role="alert">{formError}</div>}
        {children}
      </form>
    </FormValidationContext.Provider>
  );
}

function ValidatedField({ label, children, externalError, hideLabel = false }) {
  const { errors, validateField, clearField } = useContext(FormValidationContext);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const control = children;
  const name = control.props.name;
  const id = control.props.id || name;
  const error = externalError || errors[name];
  const checkbox = control.props.type === 'checkbox';
  const password = control.props.type === 'password';
  const describedBy = [control.props['aria-describedby'], error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  const input = cloneElement(control, {
    id,
    type: password && passwordVisible ? 'text' : control.props.type,
    'aria-label': label,
    'aria-invalid': error ? 'true' : undefined,
    'aria-describedby': describedBy,
    className: `${control.props.className || ''}${error ? ' is-invalid' : ''}`.trim(),
    onBlur: (event) => {
      control.props.onBlur?.(event);
      validateField(event.currentTarget);
    },
    onChange: (event) => {
      control.props.onChange?.(event);
      clearField(event.currentTarget);
    },
  });

  if (checkbox) {
    return (
      <div className="form-check auth-terms-control">
        {input}
        <label className="form-check-label" htmlFor={id}>{label}</label>
        {error && <div className="invalid-feedback d-block" id={`${id}-error`} role="alert">{error}</div>}
      </div>
    );
  }

  return (
    <>
      {!hideLabel && <label className="form-label" htmlFor={id}>{label}</label>}
      {password ? (
        <span className="password-control">
          {input}
          <button
            type="button"
            className="password-toggle"
            aria-label={passwordVisible ? 'Hide password' : 'Show password'}
            aria-controls={id}
            aria-pressed={passwordVisible}
            onClick={() => setPasswordVisible((visible) => !visible)}
          >
            <i className={`bi ${passwordVisible ? 'bi-eye-slash' : 'bi-eye'}`} aria-hidden="true" />
          </button>
        </span>
      ) : input}
      {error && <div className="invalid-feedback d-block" id={`${id}-error`} role="alert">{error}</div>}
    </>
  );
}

function PhoneFields({ phone = '', label = 'Phone number (optional)', required = false }) {
  const parts = splitPhoneNumber(phone);
  const [countryCode, setCountryCode] = useState(parts.countryCode);
  const [nationalNumber, setNationalNumber] = useState(parts.nationalNumber);
  const { clearError } = useContext(FormValidationContext);
  return (
    <div className="row g-2 phone-fields">
      <div className="col-5 col-sm-4">
        <ValidatedField label="Country code">
          <select className="form-select mb-3" name="phone_country_code" value={countryCode} onChange={(event) => setCountryCode(event.target.value)} required={required || Boolean(nationalNumber.trim())} autoComplete="tel-country-code">
            <option value="">Choose country</option>
            {countryCodes.map(([country, code]) => <option key={`${country}-${code}`} value={code}>{country} ({code})</option>)}
          </select>
        </ValidatedField>
      </div>
      <div className="col-7 col-sm-8">
        <ValidatedField label={label}>
          <input className="form-control mb-3" name="phone" type="tel" value={nationalNumber} required={required} onChange={(event) => {
            const value = event.target.value;
            setNationalNumber(value);
            if (/^09/.test(value)) setCountryCode('+63');
            if (!value.trim()) clearError('phone_country_code');
          }} pattern={String.raw`(?=(?:\D*\d){4,14}\D*$)[\d\s\(\)\.\-]+`} maxLength="25" autoComplete="tel-national" placeholder="Phone number" />
        </ValidatedField>
        <small className="form-text d-block mb-3"></small>
      </div>
    </div>
  );
}

function App() {
  const initialDirections = branchDirectionsMatch();
  const [user, setUser] = useState(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef(null);
  const noticeTimer = useRef(null);
  const applicationDetailRequest = useRef(0);
  const petsRequest = useRef(0);
  const selectedPetRestore = useRef(null);
  const petPageSize = useRef(findPageSize());
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState(
    () => window.localStorage.getItem(pendingVerificationEmailKey) || '',
  );
  const [verificationPurpose, setVerificationPurpose] = useState(
    () => window.localStorage.getItem(verificationPurposeKey) || 'registration',
  );
  const [verificationCooldownUntil, setVerificationCooldownUntil] = useState(
    () => Number(window.localStorage.getItem(verificationCooldownKey)) || 0,
  );
  const [passwordResetEmail, setPasswordResetEmail] = useState('');
  const [passwordResetToken, setPasswordResetToken] = useState('');
  const [passwordResetCooldownUntil, setPasswordResetCooldownUntil] = useState(0);
  const [page, setPage] = useState(
    () => initialDirections ? 'branch-directions' : window.localStorage.getItem(pendingVerificationEmailKey) ? 'verify-email' : 'home',
  );
  const [directionsBranchId, setDirectionsBranchId] = useState(() => initialDirections?.branchId || '');
  const [notice, setNotice] = useState(null);
  const [inlineError, setInlineError] = useState('');
  const [busy, setBusy] = useState(false);
  const [applicationSubmitting, setApplicationSubmitting] = useState(false);
  const [pets, setPets] = useState([]);
  const [petsLoading, setPetsLoading] = useState(false);
  const [petPage, setPetPage] = useState(1);
  const [petPerPage, setPetPerPage] = useState(() => findPageSize());
  const [petPagination, setPetPagination] = useState({ page: 1, per_page: findPageSize(), total: 0, total_pages: 1 });
  const [pdfBusy, setPdfBusy] = useState('');
  const [applications, setApplications] = useState([]);
  const [applicationFilters, setApplicationFilters] = useState({ search: '', status: '' });
  const [applicationDetail, setApplicationDetail] = useState(null);
  const [applicationDetailLoading, setApplicationDetailLoading] = useState(false);
  const [applicationActionBusy, setApplicationActionBusy] = useState(false);
  const [selectedPet, setSelectedPet] = useState(null);
  const [stats, setStats] = useState({});
  const [analytics, setAnalytics] = useState(null);
  const [analyticsFilters, setAnalyticsFilters] = useState({
    period: 'last_30_days',
    from: '',
    to: '',
    pet_type: '',
    pet_status: '',
    review_status: '',
    application_status: '',
    admin_id: '',
  });
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [users, setUsers] = useState([]);
  const [branches, setBranches] = useState([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchFormBusy, setBranchFormBusy] = useState(false);
  const [activity, setActivity] = useState([]);
  const [activityDate, setActivityDate] = useState('');
  const [activityPage, setActivityPage] = useState(1);
  const [activityPagination, setActivityPagination] = useState({ page: 1, total_pages: 1, total: 0 });
  const [history, setHistory] = useState([]);
  const [ownerPets, setOwnerPets] = useState([]);
  const [reviewPets, setReviewPets] = useState([]);
  const [deletionAudit, setDeletionAudit] = useState([]);
  const [reviewTab, setReviewTab] = useState('queue');
  const [notifications, setNotifications] = useState([]);
  const [filters, setFilters] = useState({ search: '', type: '', age: '', size: '', status: '', sort: 'newest', branch_id: '' });
  const [petModal, setPetModal] = useState(null);
  const [healthRecords, setHealthRecords] = useState([]);
  const [healthPet, setHealthPet] = useState(null);
  const [healthForm, setHealthForm] = useState({ record_type: 'Vaccination', title: '', record_date: new Date().toISOString().slice(0, 10), next_due_date: '', veterinarian: '', notes: '' });
  const [profile, setProfile] = useState(null);
  const [ownerPetModal, setOwnerPetModal] = useState(null);
  const [deletedPets, setDeletedPets] = useState([]);
  const [deletionTarget, setDeletionTarget] = useState(null);
  const [deletionBusy, setDeletionBusy] = useState(false);
  const [restoreBusyId, setRestoreBusyId] = useState(null);

  function notify(message, type = 'success') {
    if (type === 'danger') {
      setInlineError(message);
      return;
    }
    setInlineError('');
    window.clearTimeout(noticeTimer.current);
    setNotice({ message, type });
    noticeTimer.current = window.setTimeout(() => setNotice(null), type === 'danger' ? 7000 : 4200);
  }

  function notifyError(error) {
    setInlineError(getSubmitError(error).message);
  }

  async function loadPets(all = false, extra = {}) {
    const params = { ...extra };
    if (params.status === 'all') {
      delete params.status;
      params.all = 1;
    }
    if (all) params.all = 1;
    const requestId = ++petsRequest.current;
    const pagedRequest = params.page !== undefined;
    if (pagedRequest) setPetsLoading(true);
    try {
      const result = await api('pets', { params });
      if (requestId === petsRequest.current) {
        setPets(result.pets || []);
        if (result.pagination) {
          setPetPagination(result.pagination);
          if (result.pagination.page !== petPage) setPetPage(result.pagination.page);
        }
      }
      return result.pets || [];
    } finally {
      if (pagedRequest && requestId === petsRequest.current) setPetsLoading(false);
    }
  }

  async function loadBranches() {
    const result = await api('branches');
    setBranches(result.branches || []);
    return result.branches || [];
  }

  function openBranchDirections(branchOrId) {
    const branchId = Number(typeof branchOrId === 'object' ? branchOrId?.id : branchOrId);
    if (!Number.isSafeInteger(branchId) || branchId <= 0) return;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.history.replaceState({
      petAdoptionPage: page,
      petAdoptionSelectedPet: selectedPet,
    }, '', currentUrl);
    window.history.pushState({ petAdoptionDirections: true }, '', branchDirectionsPath(branchId));
    setDirectionsBranchId(String(branchId));
    setSelectedPet(null);
    setPage('branch-directions');
  }

  function returnFromDirections() {
    if (window.history.state?.petAdoptionDirections) {
      window.history.back();
      return;
    }
    window.history.replaceState({}, '', `${applicationBasePath() || ''}/`);
    setDirectionsBranchId('');
    setSelectedPet(null);
    setPage('home');
  }

  async function loadApplications(params = {}) {
    const result = await api('applications', { params });
    setApplications(result.applications || []);
  }

  async function loadOwnerPets() {
    const result = await api('owner-pets');
    setOwnerPets(result.pets || []);
    return result.pets || [];
  }

  async function loadReviewPets() {
    const result = await api('owner-pets', { params: { review_status: 'all' } });
    setReviewPets(result.pets || []);
  }

  async function loadDeletedPets() {
    const result = await api('deleted-pets');
    setDeletedPets(result.pets || []);
    setDeletionAudit(result.audit || []);
  }

  async function viewApplication(id) {
    const requestId = ++applicationDetailRequest.current;
    setApplicationDetail({ application: { id }, history: [], interviews: [], documents: [] });
    setApplicationDetailLoading(true);
    try {
      const result = await api('application', { params: { id } });
      if (requestId === applicationDetailRequest.current) setApplicationDetail(result);
    } catch (error) {
      if (requestId === applicationDetailRequest.current) {
        setApplicationDetail(null);
        notifyError(error);
      }
    } finally {
      if (requestId === applicationDetailRequest.current) setApplicationDetailLoading(false);
    }
  }

  async function downloadApplicationDocument(id) {
    const busyKey = `application:${id}`;
    setPdfBusy(busyKey);
    try {
      const detail = await api('application', { params: { id, pdf: 1 } });
      await downloadApplicationPdf(detail);
      notify('Application PDF downloaded.');
    } catch (error) {
      notifyError(error);
    } finally {
      setPdfBusy('');
    }
  }

  async function downloadRehomingDocument(pet) {
    const busyKey = `rehoming:${pet.id}`;
    setPdfBusy(busyKey);
    try {
      const result = await api('owner-pets', { params: { id: pet.id } });
      const record = (result.pets || []).find((item) => Number(item.id) === Number(pet.id));
      if (!record) throw new Error('Pet rehoming submission could not be found.');
      await downloadRehomingPdf(record);
      notify('Pet rehoming PDF downloaded.');
    } catch (error) {
      notifyError(error);
    } finally {
      setPdfBusy('');
    }
  }

  async function refreshApplicationDetail(id) {
    const result = await api('application', { params: { id } });
    setApplicationDetail(result);
  }

  async function loadDashboard() {
    if (user?.role === 'adopter') {
      const results = await Promise.all([api('applications'), api('history'), api('owner-pets')]);
      setApplications(results[0].applications || []);
      setHistory(results[1].history || []);
      setOwnerPets(results[2].pets || []);
      return;
    }
    const requests = [api('stats'), api('applications'), api('history')];
    if (user?.role === 'admin') requests.push(api('users'), api('activity'), api('owner-pets'));
    if (user?.role === 'branch_admin') requests.push(api('users'));
    const results = await Promise.all(requests);
    setStats(results[0].stats || {});
    setApplications(results[1].applications || []);
    setHistory(results[2].history || []);
    if (['admin','branch_admin'].includes(user?.role)) {
      setUsers(results[3].users || []);
      setActivity(results[4].activity || []);
      setReviewPets(results[5].pets || []);
    } else if (user?.role === 'branch_admin') {
      setUsers(results[3].users || []);
    }
  }

  useEffect(() => {
    api('me').then(({ user: current, csrf_token: token }) => {
      setCsrfToken(token);
      setUser(current);
      if (current && verificationPurpose === 'registration') {
        window.localStorage.removeItem(pendingVerificationEmailKey);
        window.localStorage.removeItem(verificationCooldownKey);
        window.localStorage.removeItem(verificationPurposeKey);
        setPendingVerificationEmail('');
        setPage((currentPage) => currentPage === 'verify-email' ? 'home' : currentPage);
      }
    }).catch((error) => notifyError(error));
  }, []);

  useEffect(() => {
    let active = true;
    loadBranches()
      .catch((error) => notifyError(error))
      .finally(() => { if (active) setBranchesLoaded(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const handlePopState = (event) => {
      const directions = branchDirectionsMatch();
      if (directions) {
        setDirectionsBranchId(directions.branchId);
        setSelectedPet(null);
        setPage('branch-directions');
        return;
      }
      const restoredPet = event.state?.petAdoptionSelectedPet || null;
      selectedPetRestore.current = restoredPet;
      setSelectedPet(restoredPet);
      setDirectionsBranchId('');
      setPage(event.state?.petAdoptionPage || 'home');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      return undefined;
    }
    let active = true;
    const refresh = () => api('notifications')
      .then((result) => { if (active) setNotifications(result.notifications || []); })
      .catch((error) => { if (active) notifyError(error); });
    refresh();
    const timer = window.setInterval(refresh, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user]);

  useEffect(() => {
    if (selectedPetRestore.current) {
      setSelectedPet(selectedPetRestore.current);
      selectedPetRestore.current = null;
    } else {
      setSelectedPet(null);
    }
    if (page !== 'branch-directions') {
      setDirectionsBranchId('');
      const directions = branchDirectionsMatch();
      if (directions) window.history.replaceState({}, '', `${directions.basePath || ''}/`);
    }
  }, [page]);

  useEffect(() => {
    setInlineError('');
  }, [page]);

  useEffect(() => {
    const syncPageSize = () => {
      const nextSize = findPageSize();
      if (nextSize === petPageSize.current) return;
      petPageSize.current = nextSize;
      setPetPerPage(nextSize);
      setPetPage(1);
    };
    window.addEventListener('resize', syncPageSize);
    return () => window.removeEventListener('resize', syncPageSize);
  }, []);

  useEffect(() => {
    if (page !== 'pets' || selectedPet) return undefined;
    const header = document.querySelector('.site-header');
    const footer = document.querySelector('.site-footer');
    const updateLayoutHeights = () => {
      if (header) document.documentElement.style.setProperty('--find-header-height', `${header.getBoundingClientRect().height}px`);
      if (footer) document.documentElement.style.setProperty('--find-footer-height', `${footer.getBoundingClientRect().height}px`);
    };
    document.body.classList.add('find-pets-active');
    updateLayoutHeights();
    const observer = window.ResizeObserver ? new window.ResizeObserver(updateLayoutHeights) : null;
    if (observer && header) observer.observe(header);
    if (observer && footer) observer.observe(footer);
    window.addEventListener('resize', updateLayoutHeights);
    return () => {
      document.body.classList.remove('find-pets-active');
      document.documentElement.style.removeProperty('--find-header-height');
      document.documentElement.style.removeProperty('--find-footer-height');
      window.removeEventListener('resize', updateLayoutHeights);
      observer?.disconnect();
    };
  }, [page, selectedPet]);

  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  useEffect(() => {
    if (!accountMenuOpen) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!accountMenuRef.current?.contains(event.target)) setAccountMenuOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        if (page === 'home') await loadPets(false, { page: 1, per_page: 3 });
        if (page === 'pets') await loadPets(false, { ...filters, page: petPage, per_page: petPerPage });
        if (page === 'dashboard') {
          if (user) await loadDashboard();
        }
        if (page === 'applications' && user) {
          await loadApplications(user.role === 'adopter' ? {} : applicationFilters);
        }
        if (page === 'manage-pets' && user) await loadPets(true);
        if (page === 'manage-pets' && user?.role === 'admin') await loadBranches();
        if (page === 'owner-pets' && user?.role === 'adopter') await loadOwnerPets();
        if (page === 'review-pets' && ['admin','branch_admin'].includes(user?.role)) await loadReviewPets();
        if (page === 'deleted-pets' && user?.role === 'admin') await loadDeletedPets();
        if (page === 'profile' && user) {
          const result = await api('profile');
          if (active) setProfile(result.user);
        }
        if (page === 'users' && ['admin','branch_admin'].includes(user?.role)) {
          const results = await Promise.all([
            api('users'),
            ...(user.role === 'admin' ? [api('branches')] : []),
          ]);
          if (active) {
            setUsers(results[0].users || []);
            if (results[1]) setBranches(results[1].branches || []);
          }
        }
        if (page === 'branches' && user?.role === 'admin') {
          const result = await api('branches');
          if (active) setBranches(result.branches || []);
        }
        if (page === 'activity' && ['admin','branch_admin'].includes(user?.role)) {
          const result = await api('activity', { params: { date: activityDate, page: activityPage } });
          if (active) {
            setActivity(result.activity || []);
            setActivityPagination(result.pagination);
            if (result.pagination.page !== activityPage) setActivityPage(result.pagination.page);
          }
        }
        if (page === 'analytics' && user?.role === 'admin') {
          setAnalyticsLoading(true);
          try {
            const result = await api('analytics', { params: analyticsFilters });
            if (active) setAnalytics(result.analytics);
          } finally {
            if (active) setAnalyticsLoading(false);
          }
        }
      } catch (error) {
        if (active) notifyError(error);
      }
    };
    run();
    return () => { active = false; };
  }, [page, user, filters, petPage, petPerPage, activityDate, activityPage, applicationFilters, analyticsFilters]);

  function updatePetFilters(update) {
    setPetPage(1);
    setFilters((current) => ({ ...current, ...(typeof update === 'function' ? update(current) : update) }));
  }

  const openPet = async (pet) => {
    try {
      const result = await api('pet', { params: { id: pet.id } });
      setSelectedPet({ ...result.pet, health_records: result.health_records || [] });
    } catch (error) { throw error; }
  };

  async function submitAuth(event, mode) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget).entries());
    if (mode === 'register') addCountryCode(data);
    setBusy(true);
    try {
      if (mode === 'register') {
        const result = await api('register', { method: 'POST', data });
        const email = String(data.email).trim().toLowerCase();
        const cooldownUntil = Date.now() + (result.resend_after_seconds || 60) * 1000;
        window.localStorage.setItem(pendingVerificationEmailKey, email);
        window.localStorage.setItem(verificationCooldownKey, String(cooldownUntil));
        window.localStorage.setItem(verificationPurposeKey, 'registration');
        setPendingVerificationEmail(email);
        setVerificationPurpose('registration');
        setVerificationCooldownUntil(cooldownUntil);
        setPage('verify-email');
        notify('We sent a verification code to your email address.');
      } else {
        const result = await api('login', { method: 'POST', data });
        setCsrfToken(result.csrf_token);
        setUser(result.user);
        if (verificationPurpose === 'registration' &&
            pendingVerificationEmail.toLowerCase() === result.user.email.toLowerCase()) {
          window.localStorage.removeItem(pendingVerificationEmailKey);
          window.localStorage.removeItem(verificationCooldownKey);
          window.localStorage.removeItem(verificationPurposeKey);
          setPendingVerificationEmail('');
          setVerificationPurpose('registration');
          setVerificationCooldownUntil(0);
        }
        setPage('dashboard');
        notify(`Welcome back, ${result.user.full_name.split(' ')[0]}!`);
      }
    } catch (error) { throw error; }
    finally { setBusy(false); }
  }

  async function resendVerification(email = pendingVerificationEmail, purpose = verificationPurpose) {
    setBusy(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const result = await api('email-verification-resend', {
        method: 'POST',
        data: { email: normalizedEmail, purpose },
      });
      const cooldownUntil = Date.now() + (result.resend_after_seconds || 60) * 1000;
      window.localStorage.setItem(pendingVerificationEmailKey, normalizedEmail);
      window.localStorage.setItem(verificationCooldownKey, String(cooldownUntil));
      window.localStorage.setItem(verificationPurposeKey, purpose);
      setPendingVerificationEmail(normalizedEmail);
      setVerificationPurpose(purpose);
      setVerificationCooldownUntil(cooldownUntil);
      setPage('verify-email');
      notify(result.message);
      return true;
    } catch (error) {
      throw error;
    } finally {
      setBusy(false);
    }
  }

  async function verifyEmail(code) {
    setBusy(true);
    try {
      const result = await api('email-verification', {
        method: 'POST',
        data: { email: pendingVerificationEmail, code, purpose: verificationPurpose },
      });
      window.localStorage.removeItem(pendingVerificationEmailKey);
      window.localStorage.removeItem(verificationCooldownKey);
      window.localStorage.removeItem(verificationPurposeKey);
      setPendingVerificationEmail('');
      setVerificationPurpose('registration');
      setVerificationCooldownUntil(0);
      if (verificationPurpose === 'email_change') {
        setUser(result.user);
        setProfile(result.user);
        setPage('profile');
      } else {
        setPage('login');
      }
      notify(result.message);
      return true;
    } catch (error) {
      throw error;
    } finally {
      setBusy(false);
    }
  }

  async function requestPasswordReset(email) {
    setBusy(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const result = await api('password-reset-request', {
        method: 'POST',
        data: { email: normalizedEmail },
      });
      setPasswordResetEmail(normalizedEmail);
      setPasswordResetToken('');
      setPasswordResetCooldownUntil(Date.now() + (result.resend_after_seconds || 60) * 1000);
      setPage('forgot-password-code');
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function verifyPasswordResetCode(code) {
    setBusy(true);
    try {
      const result = await api('password-reset-verify', {
        method: 'POST',
        data: { email: passwordResetEmail, code },
      });
      setPasswordResetToken(result.reset_token);
      setPage('forgot-password-new');
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function completePasswordReset(newPassword, confirmPassword) {
    setBusy(true);
    try {
      const result = await api('password-reset-complete', {
        method: 'POST',
        data: {
          email: passwordResetEmail,
          reset_token: passwordResetToken,
          new_password: newPassword,
          confirm_password: confirmPassword,
        },
      });
      setPasswordResetEmail('');
      setPasswordResetToken('');
      setPasswordResetCooldownUntil(0);
      setPage('login');
      notify(result.message);
      return true;
    } finally {
      setBusy(false);
    }
  }

  function returnToRegistration() {
    window.localStorage.removeItem(pendingVerificationEmailKey);
    window.localStorage.removeItem(verificationCooldownKey);
    window.localStorage.removeItem(verificationPurposeKey);
    setPendingVerificationEmail('');
    setVerificationPurpose('registration');
    setVerificationCooldownUntil(0);
    setPage('register');
  }

  function returnToVerificationSource() {
    if (verificationPurpose === 'email_change') {
      setPage('profile');
      return;
    }
    returnToRegistration();
  }

  function startVerificationForEmail(email) {
    return resendVerification(email, 'registration');
  }

  async function startEmailChange(event) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get('new_email') || '').trim().toLowerCase();
    setBusy(true);
    try {
      const result = await api('email-change-request', { method: 'POST', data: { email } });
      const cooldownUntil = Date.now() + (result.resend_after_seconds || 60) * 1000;
      window.localStorage.setItem(pendingVerificationEmailKey, email);
      window.localStorage.setItem(verificationCooldownKey, String(cooldownUntil));
      window.localStorage.setItem(verificationPurposeKey, 'email_change');
      setPendingVerificationEmail(email);
      setVerificationPurpose('email_change');
      setVerificationCooldownUntil(cooldownUntil);
      setPage('verify-email');
      notify(result.message);
    } catch (error) {
      throw error;
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      await api('logout', { method: 'POST', data: {} });
      notify('You have been signed out.');
    } catch (error) {
      notifyError(error);
    } finally {
      setCsrfToken('');
      setUser(null);
      setSelectedPet(null);
      setProfile(null);
      setApplications([]);
      setApplicationDetail(null);
      setHistory([]);
      setPets([]);
      setOwnerPets([]);
      setReviewPets([]);
      setPage('home');
      setBusy(false);
    }
  }

  async function submitApplication(values) {
    if (!selectedPet || applicationSubmitting) return;
    setApplicationSubmitting(true);
    try {
      const formData = values instanceof FormData ? values : new FormData(values);
      formData.set('pet_id', String(selectedPet.id));
      const result = await api('applications', {
        method: 'POST',
        data: formData,
      });
      Modal.getInstance(document.getElementById('application-modal'))?.hide();
      setSelectedPet(null);
      setPage('applications');
      notify(`Application ${result.application_code} submitted successfully. You can follow its progress here.`);
    } catch (error) { throw error; }
    finally { setApplicationSubmitting(false); }
  }

  async function reviewApplication(id, status, remarks = '') {
    if (['Approved','Rejected','Completed'].includes(status) &&
        !window.confirm(`Confirm that you want to mark this application ${status.toLowerCase()}?`)) return;
    setApplicationActionBusy(true);
    try {
      await api('application', { method: 'PUT', params: { id }, data: { status, staff_remarks: remarks } });
      await Promise.all([
        loadApplications(applicationFilters),
        applicationDetail?.application?.id === id ? refreshApplicationDetail(id) : Promise.resolve(),
      ]);
      notify(`Application marked ${status.toLowerCase()}. The applicant can see the update in their timeline.`);
    } catch (error) { throw error; }
    finally { setApplicationActionBusy(false); }
  }

  async function addApplicationNote(id, note) {
    setApplicationActionBusy(true);
    try {
      await api('application-note', { method: 'POST', params: { id }, data: { note } });
      await refreshApplicationDetail(id);
      notify('Internal note saved.');
    } catch (error) { throw error; }
    finally { setApplicationActionBusy(false); }
  }

  async function saveApplicationInterview(applicationId, interviewId, values) {
    setApplicationActionBusy(true);
    try {
      await api('application-interview', {
        method: interviewId ? 'PUT' : 'POST',
        params: { application_id: applicationId, ...(interviewId ? { id: interviewId } : {}) },
        data: values,
      });
      await refreshApplicationDetail(applicationId);
      notify('Interview details saved.');
    } catch (error) { throw error; }
    finally { setApplicationActionBusy(false); }
  }

  async function savePet(event) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const edit = Boolean(petModal?.id);
    try {
      await api(edit ? 'pet' : 'pets', {
        method: edit ? 'POST' : 'POST',
        params: edit ? { id: petModal.id } : undefined,
        data: formData,
      });
      setPetModal(null);
      await loadPets(true);
      notify(edit ? 'Pet profile updated.' : 'Pet profile created.');
    } catch (error) { throw error; }
  }

  async function saveOwnerPet(event) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const edit = Boolean(ownerPetModal?.id);
    const responding = Boolean(ownerPetModal?.responseMode);
    setBusy(true);
    try {
      await api(responding ? 'owner-pet-response' : edit ? 'owner-pet' : 'owner-pets', {
        method: 'POST',
        params: edit ? { id: ownerPetModal.id } : undefined,
        data: formData,
      });
      setOwnerPetModal(null);
      await loadOwnerPets();
      await refreshNotifications();
      notify(responding ? 'Your requested information was submitted for review.' : edit ? 'Your pet information was resubmitted for admin review.' : 'Your pet submission is pending admin review.');
    } catch (error) { throw error; }
    finally { setBusy(false); }
  }

  async function reviewPetSubmission(pet, reviewStatus, reviewNote) {
    setBusy(true);
    try {
      await api('owner-pet-review', {
        method: 'POST',
        params: { id: pet.id },
        data: { review_status: reviewStatus, review_note: reviewNote },
      });
      await Promise.all([loadReviewPets(), loadPets(true)]);
      notify(`${pet.name}'s submission marked ${reviewStatus.toLowerCase()}.`);
    } catch (error) { notifyError(error); }
    finally { setBusy(false); }
  }

  async function openNotification(notification) {
    try {
      if (!notification.read_at) {
        await api('notifications', { method: 'POST', params: { id: notification.id }, data: {} });
        setNotifications((current) => current.map((item) => item.id === notification.id
          ? { ...item, read_at: new Date().toISOString() }
          : item));
      }
      if (notification.application_id) {
        await viewApplication(notification.application_id);
      } else if (notification.event_type === 'pet_record_archived') {
        notify('This pet submission was archived by an administrator and is no longer available for editing.', 'info');
      } else if (notification.pet_id) {
        if (user?.role === 'admin') {
          setReviewTab(['Approved','Rejected'].includes(notification.pet_review_status) ? 'reviewed' : 'queue');
          setPage('review-pets');
        } else {
          const result = await api('owner-pet', { params: { id: notification.pet_id } });
          setPage('owner-pets');
          if (result.pet.review_status === 'Needs More Information') {
            setOwnerPetModal({ ...result.pet, responseMode: true });
          }
        }
      }
    } catch (error) { notifyError(error); }
  }

  async function refreshNotifications() {
    const result = await api('notifications');
    setNotifications(result.notifications || []);
  }

  async function markAllNotificationsRead() {
    try {
      await api('notifications', { method: 'POST', params: { all: 1 }, data: { all: true } });
      setNotifications((current) => current.map((item) => item.read_at ? item : { ...item, read_at: new Date().toISOString() }));
    } catch (error) { notifyError(error); }
  }

  async function markNotificationRead(notification) {
    try {
      await api('notifications', { method: 'POST', params: { id: notification.id }, data: {} });
      setNotifications((current) => current.map((item) => item.id === notification.id
        ? { ...item, read_at: new Date().toISOString() }
        : item));
    } catch (error) { notifyError(error); }
  }

  function deletePet(pet) {
    setDeletionTarget(pet);
  }

  async function archivePet(reason, explanation) {
    if (!deletionTarget) return;
    setDeletionBusy(true);
    try {
      await api('pet', {
        method: 'DELETE',
        params: { id: deletionTarget.id },
        data: { reason, explanation },
      });
      if (page === 'manage-pets') await loadPets(true);
      if (page === 'review-pets') await loadReviewPets();
      await loadDeletedPets();
      setDeletionTarget(null);
      notify(`${deletionTarget.name}'s record was moved to Deleted records.`);
    } catch (error) {
      throw error;
    } finally {
      setDeletionBusy(false);
    }
  }

  async function restorePet(pet) {
    setRestoreBusyId(pet.id);
    try {
      await api('restore-pet', { method: 'POST', data: { id: pet.id } });
      await loadDeletedPets();
      if (pet.submission_owner_id) await loadReviewPets();
      else if (page === 'manage-pets') await loadPets(true);
      notify(`${pet.name}'s record was restored.`);
    } catch (error) {
      notifyError(error);
    } finally {
      setRestoreBusyId(null);
    }
  }

  async function showHealth(pet) {
    try {
      const result = await api('health', { params: { pet_id: pet.id } });
      setHealthPet(pet);
      setHealthRecords(result.records || []);
    } catch (error) { notifyError(error); }
  }

  async function addHealth(event) {
    event.preventDefault();
    try {
      await api('health', { method: 'POST', data: { ...healthForm, pet_id: healthPet.id } });
      const result = await api('health', { params: { pet_id: healthPet.id } });
      setHealthRecords(result.records || []);
      setHealthForm({ record_type: 'Vaccination', title: '', record_date: new Date().toISOString().slice(0, 10), next_due_date: '', veterinarian: '', notes: '' });
      notify('Health record added.');
    } catch (error) { throw error; }
  }

  async function deleteHealth(id) {
    if (!window.confirm('Delete this health record?')) return;
    try {
      await api('health-record', { method: 'DELETE', params: { id } });
      setHealthRecords((records) => records.filter((record) => record.id !== id));
      notify('Health record deleted.');
    } catch (error) { notifyError(error); }
  }

  async function updateUser(account, changes) {
    try {
      await api('users', { method: 'PUT', params: { id: account.id }, data: changes });
      const results = await Promise.all([
        api('users'),
        ...(user?.role === 'admin' ? [api('branches')] : []),
      ]);
      setUsers(results[0].users || []);
      if (results[1]) setBranches(results[1].branches || []);
      notify('Account updated.');
    } catch (error) { notifyError(error); }
  }

  async function saveBranch(event, branch) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    setBranchFormBusy(true);
    try {
      await api('branches', {
        method: branch?.id ? 'PUT' : 'POST',
        params: branch?.id ? { id: branch.id } : undefined,
        data: values,
      });
      await loadBranches();
      notify(branch?.id ? 'Branch updated.' : 'Branch created.');
      return true;
    } catch (error) {
      throw error;
    } finally {
      setBranchFormBusy(false);
    }
  }

  async function updateBranch(branch, changes) {
    setBranchFormBusy(true);
    try {
      await api('branches', {
        method: 'PUT',
        params: { id: branch.id },
        data: { ...branch, ...changes },
      });
      await loadBranches();
      notify('Branch status updated.');
    } catch (error) {
      notifyError(error);
    } finally {
      setBranchFormBusy(false);
    }
  }
  async function saveProfile(event) {
    event.preventDefault();
    const values = addCountryCode(Object.fromEntries(new FormData(event.currentTarget).entries()));
    try {
      const result = await api('profile', { method: 'PUT', data: values });
      setUser((current) => ({ ...current, ...result.user }));
      setProfile(result.user);
      notify('Profile saved.');
    } catch (error) { throw error; }
  }

  async function savePassword(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      await api('password', { method: 'POST', data: values });
      event.currentTarget.reset();
      notify('Password updated.');
    } catch (error) { throw error; }
  }

  const pendingCount = useMemo(() => applications.filter((app) => ['Pending', 'Under Review', 'For Interview'].includes(app.status)).length, [applications]);
  const directionsBranch = branches.find((branch) => Number(branch.id) === Number(directionsBranchId));

  return (
    <>
      <header className="site-header">
        <nav className="navbar navbar-expand-lg container py-3">
          <a className="navbar-brand brand-mark" href="#" onClick={(event) => { event.preventDefault(); setPage('home'); setSelectedPet(null); }}>
            <span className="brand-icon"><i className="bi bi-heart-fill" /></span>
            <span>happy<span className="brand-accent">tails</span><small>ANIMAL SHELTER</small></span>
          </a>
          <button className="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#main-nav" aria-label="Toggle navigation"><span className="navbar-toggler-icon" /></button>
          <div className="collapse navbar-collapse" id="main-nav">
            <div className="navbar-nav ms-auto align-items-lg-center gap-lg-3">
              <NavButton onClick={() => { setSelectedPet(null); setPage('home'); }}>Home</NavButton>
              <NavButton onClick={() => { setSelectedPet(null); setPage('pets'); }}>Find a pet</NavButton>
              {user && <NavButton onClick={() => { setSelectedPet(null); setPage('dashboard'); }}>Dashboard{user.role !== 'adopter' && pendingCount > 0 && <span className="nav-count">{pendingCount}</span>}</NavButton>}
              {user && <NavButton onClick={() => setPage('notifications')}><i className="bi bi-bell-fill me-1" aria-hidden="true" />Notifications{notifications.some((item) => !item.read_at) && <span className="nav-count">{notifications.filter((item) => !item.read_at).length}</span>}</NavButton>}
              {user?.role === 'adopter' && <NavButton onClick={() => setPage('owner-pets')}>My listed pets</NavButton>}
              {user?.role === 'adopter' && <NavButton onClick={() => { setOwnerPetModal({}); setPage('owner-pets'); }}>Rehome a pet</NavButton>}
              {['staff','investigator','branch_admin','admin'].includes(user?.role) && <NavButton onClick={() => setPage('manage-pets')}>Manage pets</NavButton>}
              {['admin','branch_admin'].includes(user?.role) && <NavButton onClick={() => { setReviewTab('queue'); setPage('review-pets'); }}>Pet submissions{reviewPets.filter((pet) => ['Pending','Needs More Information','Resubmitted for Review'].includes(pet.review_status)).length > 0 && <span className="nav-count">{reviewPets.filter((pet) => ['Pending','Needs More Information','Resubmitted for Review'].includes(pet.review_status)).length}</span>}</NavButton>}
              {user?.role === 'admin' && <NavButton onClick={() => setPage('deleted-pets')}>Deleted records</NavButton>}
              {['admin','branch_admin'].includes(user?.role) && <NavButton onClick={() => setPage('users')}>{user.role === 'admin' ? 'Accounts' : 'Branch staff'}</NavButton>}
              {user?.role === 'admin' && <NavButton onClick={() => setPage('branches')}>Branches</NavButton>}
              {user?.role === 'admin' && <NavButton onClick={() => setPage('analytics')}>Analytics</NavButton>}
              {user ? (
                <div className="dropdown" ref={accountMenuRef}>
                  <button type="button" className="btn btn-outline-green dropdown-toggle rounded-pill px-3" aria-expanded={accountMenuOpen} onClick={() => setAccountMenuOpen((open) => !open)}>{user.full_name.split(' ')[0]}</button>
                  <ul className={`dropdown-menu dropdown-menu-end shadow-sm${accountMenuOpen ? ' show' : ''}`}>
                    <li><button type="button" className="dropdown-item" onClick={() => { setAccountMenuOpen(false); setPage('profile'); }}><i className="bi bi-person me-2" />Profile settings</button></li>
                    <li><button type="button" className="dropdown-item" onClick={() => { setAccountMenuOpen(false); setPage('applications'); }}><i className="bi bi-card-checklist me-2" />Applications</button></li>
                    <li><hr className="dropdown-divider" /></li>
                    <li><button type="button" className="dropdown-item text-danger" onClick={() => { setAccountMenuOpen(false); logout(); }} disabled={busy}><i className="bi bi-box-arrow-right me-2" />{busy ? 'Signing out...' : 'Sign out'}</button></li>
                  </ul>
                </div>
              ) : <button className="btn btn-green rounded-pill px-4" onClick={() => setPage('login')}>Sign in <i className="bi bi-arrow-right ms-1" /></button>}
            </div>
          </div>
        </nav>
      </header>

      {notice && <div className={`toast-message alert alert-${notice.type}`} role="status" aria-live="polite"><i className={`bi ${notice.type === 'success' ? 'bi-check-circle-fill' : notice.type === 'warning' ? 'bi-exclamation-triangle-fill' : 'bi-info-circle-fill'} me-2`} />{notice.message}<button className="btn-close ms-3" onClick={() => setNotice(null)} aria-label="Close" /></div>}

      <main className={page === 'pets' && !selectedPet ? 'find-main' : undefined}>
        {inlineError && !applicationDetail && <div className="container inline-page-error"><div className="alert alert-danger d-flex align-items-start justify-content-between gap-3 mb-0" role="alert"><span>{inlineError}</span><button type="button" className="btn-close" onClick={() => setInlineError('')} aria-label="Dismiss error" /></div></div>}
        {page === 'branch-directions' ? branchesLoaded ? <Suspense fallback={<div className="container page-section"><div className="branch-map-loading" role="status">Loading directions map…</div></div>}>
          <BranchDirections branch={directionsBranch} onBack={returnFromDirections} />
        </Suspense> : <div className="container page-section"><div className="branch-map-loading" role="status">Loading branch details…</div></div> : selectedPet ? <PetDetails pet={selectedPet} user={user} branches={branches} onBack={() => setSelectedPet(null)} onApply={submitApplication} applicationSubmitting={applicationSubmitting} onLogin={() => { setSelectedPet(null); setPage('login'); }} onGetDirections={openBranchDirections} /> : (
          <>
            {page === 'home' && <Home pets={pets} onBrowse={() => setPage('pets')} onSelect={openPet} />}
            {page === 'pets' && <PetListing pets={pets} branches={branches} filters={filters} onFiltersChange={updatePetFilters} pagination={petPagination} loading={petsLoading} onPageChange={setPetPage} onSelect={openPet} />}
            {['login', 'register'].includes(page) && <AuthPage mode={page} busy={busy} onSubmit={submitAuth} onSwitch={setPage} onVerifyEmail={startVerificationForEmail} onForgotPassword={() => setPage('forgot-password')} />}
            {page === 'verify-email' && <EmailVerificationPage email={pendingVerificationEmail} purpose={verificationPurpose} busy={busy} cooldownUntil={verificationCooldownUntil} onVerify={verifyEmail} onResend={() => resendVerification()} onBack={returnToVerificationSource} />}
            {['forgot-password','forgot-password-code','forgot-password-new'].includes(page) && <PasswordRecoveryPage
              stage={page}
              email={passwordResetEmail}
              busy={busy}
              cooldownUntil={passwordResetCooldownUntil}
              onRequest={requestPasswordReset}
              onVerify={verifyPasswordResetCode}
              onReset={completePasswordReset}
              onBack={() => setPage('login')}
              onBackToRequest={() => setPage('forgot-password')}
            />}
            {page === 'dashboard' && user && <Dashboard user={user} stats={stats} applications={applications} history={history} ownerPets={ownerPets} onReview={reviewApplication} onView={viewApplication} onNavigate={setPage} onEditPet={setOwnerPetModal} onRespondPet={(pet) => setOwnerPetModal({ ...pet, responseMode: true })} onSelectPet={async (id) => { const pet = pets.find((item) => Number(item.id) === Number(id)) || { id }; openPet(pet); }} />}
            {page === 'applications' && user && <ApplicationsPage applications={applications} role={user.role} filters={applicationFilters} onFiltersChange={setApplicationFilters} onView={viewApplication} onDownloadPdf={downloadApplicationDocument} pdfBusy={pdfBusy} />}
            {page === 'notifications' && user && <NotificationsPage notifications={notifications} onOpen={openNotification} onMarkRead={markNotificationRead} onMarkAllRead={markAllNotificationsRead} />}
            {page === 'manage-pets' && ['staff','investigator','branch_admin','admin'].includes(user?.role) && <ManagePets pets={pets} canArchive={user.role === 'admin'} onAdd={() => setPetModal({ ...blankPet })} onEdit={(pet) => setPetModal({ ...blankPet, ...pet })} onDelete={deletePet} onHealth={showHealth} />}
            {page === 'owner-pets' && user?.role === 'adopter' && <OwnerPetsPage pets={ownerPets} applications={applications.filter((application) => application.is_owner_inquiry)} onAdd={() => setOwnerPetModal({})} onEdit={setOwnerPetModal} onRespond={(pet) => setOwnerPetModal({ ...pet, responseMode: true })} onViewApplications={() => setPage('applications')} />}
            {page === 'review-pets' && ['admin','branch_admin'].includes(user?.role) && <PetSubmissionReviewPage pets={reviewPets} busy={busy} canArchive={user.role === 'admin'} tab={reviewTab} onTabChange={setReviewTab} onReview={reviewPetSubmission} onDelete={deletePet} onDownloadPdf={downloadRehomingDocument} pdfBusy={pdfBusy} />}
            {page === 'deleted-pets' && user?.role === 'admin' && <DeletedPetsPage pets={deletedPets} audit={deletionAudit} restoreBusyId={restoreBusyId} onRestore={restorePet} />}
            {page === 'profile' && user && <ProfilePage profile={profile || user} onSave={saveProfile} onPassword={savePassword} onRequestEmailChange={startEmailChange} busy={busy} pendingEmail={verificationPurpose === 'email_change' ? pendingVerificationEmail : ''} onResumeEmailChange={() => setPage('verify-email')} />}
            {page === 'users' && ['admin','branch_admin'].includes(user?.role) && <UsersPage users={users} branches={branches} role={user.role} onUpdate={updateUser} />}
            {page === 'branches' && user?.role === 'admin' && <BranchesPage branches={branches} busy={branchFormBusy} onSave={saveBranch} onUpdate={updateBranch} onGetDirections={openBranchDirections} />}
            {page === 'activity' && ['admin','branch_admin'].includes(user?.role) && <ActivityPage activity={activity} date={activityDate} onDateChange={(date) => { setActivityDate(date); setActivityPage(1); }} pagination={activityPagination} onPageChange={setActivityPage} />}
            {page === 'analytics' && user?.role === 'admin' && <AnalyticsDashboard analytics={analytics} filters={analyticsFilters} onApplyFilters={setAnalyticsFilters} loading={analyticsLoading} onNavigate={setPage} />}
          </>
        )}
      </main>

      <Footer onBrowse={() => setPage('pets')} />

      {petModal && <PetModal pet={petModal} branches={branches} canAssignBranch={user?.role === 'admin'} onClose={() => setPetModal(null)} onSave={savePet} />}
      {user?.role === 'adopter' && ownerPetModal && <OwnerPetModal pet={ownerPetModal} branches={branches} responseMode={Boolean(ownerPetModal.responseMode)} busy={busy} onClose={() => setOwnerPetModal(null)} onSave={saveOwnerPet} />}
      {healthPet && <HealthModal pet={healthPet} records={healthRecords} form={healthForm} setForm={setHealthForm} onClose={() => setHealthPet(null)} onSubmit={addHealth} onDelete={deleteHealth} />}
      {applicationDetail && <ApplicationDetailsModal detail={applicationDetail} loading={applicationDetailLoading} role={user?.role} busy={applicationActionBusy} pdfBusy={pdfBusy} error={inlineError} onClearError={() => setInlineError('')} onDownloadPdf={downloadApplicationDocument} onClose={() => { applicationDetailRequest.current += 1; setApplicationDetail(null); }} onReview={reviewApplication} onAddNote={addApplicationNote} onSaveInterview={saveApplicationInterview} />}
      {deletionTarget && <DeletePetModal pet={deletionTarget} busy={deletionBusy} onCancel={() => setDeletionTarget(null)} onConfirm={archivePet} />}
    </>
  );
}

function NavButton({ children, onClick }) {
  return <button className="nav-link" onClick={onClick}>{children}</button>;
}

function Home({ pets, onBrowse, onSelect }) {
  return (
    <>
      <section className="hero-section">
        <div className="container hero-grid">
          <div className="hero-copy">
            <div className="eyebrow"><span /> FIND YOUR FOREVER FRIEND</div>
            <h1>A little love can<br />change <em>everything.</em></h1>
            <p>Every pet deserves a safe, loving home. Meet the wonderful animals waiting to make your family complete.</p>
            <div className="d-flex flex-wrap gap-3 mt-4">
              <button className="btn btn-green btn-lg rounded-pill px-4" onClick={onBrowse}>Meet our pets <i className="bi bi-arrow-right ms-2" /></button>
              <div className="trust-note"><span className="trust-icon"><i className="bi bi-heart" /></span><span>Adopt, don't shop<br /><strong>Find your new best friend</strong></span></div>
            </div>
            <div className="hero-stats"><div><strong>100%</strong><span>Love guaranteed</span></div><div><strong>Every day</strong><span>New friends arrive</span></div><div><strong>One home</strong><span>Can change a life</span></div></div>
          </div>
          <div className="hero-visual">
            <img src="https://images.unsplash.com/photo-1548199973-03cce0bbc87b?auto=format&fit=crop&w=1100&q=90" alt="Two happy dogs in a sunny field" />
            <div className="hero-badge"><i className="bi bi-heart-fill" /><span>Best friends<br /><strong>are waiting</strong></span></div>
            <span className="hero-doodle">✳</span>
          </div>
        </div>
        <div className="hero-wave" />
      </section>
      <section className="section-space container">
        <div className="section-heading"><div><span className="eyebrow">READY TO MEET YOU</span><h2>Featured friends</h2><p>Get to know a few of the lovely faces at our shelter.</p></div><button className="btn btn-outline-green rounded-pill px-4" onClick={onBrowse}>See all pets <i className="bi bi-arrow-up-right ms-1" /></button></div>
        <div className="row g-4">{pets.slice(0, 3).map((pet) => <div className="col-md-6 col-lg-4" key={pet.id}><PetCard pet={pet} onClick={() => onSelect(pet)} /></div>)}</div>
        {!pets.length && <EmptyState title="New friends are on their way" text="Please check back soon for pets looking for a home." />}
      </section>
      <section className="how-section section-space">
        <div className="container"><div className="text-center mb-5"><span className="eyebrow">A SIMPLE, LOVING PROCESS</span><h2>How adoption works</h2><p className="text-muted">Three little steps toward a whole lot of love.</p></div>
          <div className="row g-4">{[['bi-search-heart', 'Meet your match', 'Browse our pets and find the one who feels like family.'], ['bi-file-earmark-heart', 'Apply to adopt', 'Tell us a little about your home and the care you can offer.'], ['bi-house-heart', 'Welcome them home', 'Our team will be in touch to help with your adoption.']].map(([icon, title, copy], i) => <div className="col-md-4" key={title}><div className="step-card"><div className="step-number">0{i + 1}</div><div className="step-icon"><i className={`bi ${icon}`} /></div><h3>{title}</h3><p>{copy}</p></div></div>)}</div>
        </div>
      </section>
      <section className="container section-space"><div className="callout-banner"><div><span className="eyebrow">YOUR NEW CHAPTER STARTS HERE</span><h2>Make room for a little more love.</h2><p>Your best friend might be waiting just around the corner.</p></div><button className="btn btn-light rounded-pill px-4" onClick={onBrowse}>Find your pet <i className="bi bi-arrow-right ms-2" /></button><span className="callout-paw">♥</span></div></section>
    </>
  );
}

function PetCard({ pet, onClick }) {
  return <article className="pet-card" onClick={onClick} role="button" tabIndex="0" onKeyDown={(event) => event.key === 'Enter' && onClick()}>
    <div className="pet-card-photo"><img src={photoUrl(pet.photo) || fallbackPhoto} alt={pet.name} /><span className="pet-type">{pet.type}</span><button aria-label={`View ${pet.name}`} className="favorite-mark" onClick={(event) => { event.stopPropagation(); onClick(); }}><i className="bi bi-arrow-up-right" /></button></div>
    <div className="pet-card-body"><div className="d-flex justify-content-between align-items-start"><div><h3>{pet.name}</h3><p className="pet-breed">{pet.breed || pet.type} · {ageLabel(pet.age_months)}</p><p className="pet-breed"><i className="bi bi-geo-alt me-1" />{pet.branch_name || 'Shelter branch'}</p></div><span className="gender-chip">{pet.gender === 'Female' ? '♀' : pet.gender === 'Male' ? '♂' : '?'}</span></div><div className="pet-card-bottom"><span><i className="bi bi-rulers me-1" />{pet.size} size</span><span className="text-green fw-semibold">Meet me <i className="bi bi-arrow-right" /></span></div></div>
  </article>;
}

function PetListing({ pets, branches, filters, onFiltersChange, pagination, loading, onPageChange, onSelect }) {
  const update = (key, value) => onFiltersChange((current) => ({ [key]: value }));
  const total = Number(pagination.total) || 0;
  const page = Number(pagination.page) || 1;
  const perPage = Number(pagination.per_page) || 1;
  const totalPages = Number(pagination.total_pages) || 1;
  const firstItem = total ? (page - 1) * perPage + 1 : 0;
  const lastItem = Math.min(page * perPage, total);
  const pageNumbers = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter((number) => number >= 1 && number <= totalPages)
    .sort((left, right) => left - right);
  const paginationItems = pageNumbers.flatMap((number, index) => {
    const previous = pageNumbers[index - 1];
    return previous && number - previous > 1 ? [`ellipsis-${previous}` , number] : [number];
  });
  return <section className="page-section container find-listing">
    <div className="page-title"><div><span className="eyebrow">THEY'RE WAITING FOR YOU</span><h1>Find your new best friend</h1><p>Filter by what matters to you, then meet the pets who match.</p></div><div className="listing-count"><strong>{total}</strong><span>little hearts<br />looking for home</span></div></div>
    <div className="filter-panel row g-3 align-items-end">
      <div className="col-12 col-md-2"><label className="form-label">Search</label><div className="input-icon"><i className="bi bi-search" /><input className="form-control" value={filters.search} onChange={(e) => update('search', e.target.value)} placeholder="Name or breed" /></div></div>
      <div className="col-6 col-md-2"><label className="form-label">Pet type</label><select className="form-select" value={filters.type} onChange={(e) => update('type', e.target.value)}><option value="">All pets</option>{['Dog','Cat','Rabbit','Bird','Other'].map((x) => <option key={x}>{x}</option>)}</select></div>
      <div className="col-6 col-md-1"><label className="form-label">Age</label><select className="form-select" value={filters.age} onChange={(e) => update('age', e.target.value)}><option value="">Any age</option><option value="young">Under 1 year</option><option value="adult">1–6 years</option><option value="senior">7+ years</option></select></div>
      <div className="col-6 col-md-1"><label className="form-label">Size</label><select className="form-select" value={filters.size} onChange={(e) => update('size', e.target.value)}><option value="">Any</option>{['Small','Medium','Large'].map((x) => <option key={x}>{x}</option>)}</select></div>
      <div className="col-6 col-md-2"><label className="form-label">Availability</label><select className="form-select" value={filters.status} onChange={(e) => update('status', e.target.value)}><option value="">Available</option><option value="all">All statuses</option><option>Pending Adoption</option><option>Adopted</option></select></div>
      <div className="col-6 col-md-2"><label className="form-label">Branch location</label><select className="form-select" value={filters.branch_id || ''} onChange={(e) => update('branch_id', e.target.value)}><option value="">All branches</option>{branches.filter((branch) => branch.is_active !== false && branch.is_active !== 'f').map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></div>
      <div className="col-6 col-md-1"><label className="form-label">Sort</label><select className="form-select" value={filters.sort || 'newest'} onChange={(e) => update('sort', e.target.value)}><option value="newest">Newest</option><option value="name">Name</option><option value="youngest">Youngest</option></select></div>
      <div className="col-6 col-md-1"><label className="form-label visually-hidden">Clear filters</label><button className="btn btn-light w-100" title="Clear filters" aria-label="Clear filters" onClick={() => onFiltersChange({ search: '', type: '', age: '', size: '', status: '', sort: 'newest', branch_id: '' })}><i className="bi bi-arrow-counterclockwise" /></button></div>
    </div>
    <div className="find-results" aria-live="polite">
      {loading && <div className="find-loading"><span className="spinner-border spinner-border-sm" role="status" /><span>Loading pets…</span></div>}
      {!loading && pets.length > 0 && <div className="find-pet-grid">{pets.map((pet) => <PetCard pet={pet} onClick={() => onSelect(pet)} key={pet.id} />)}</div>}
      {!loading && !pets.length && <EmptyState title="No pets match just yet" text="Try changing your filters, or check back soon for new arrivals." />}
    </div>
    {total > 0 && <nav className="find-pagination" aria-label="Pet listing pages">
      <span className="find-page-summary">Showing {firstItem}–{lastItem} of {total} pets <span>· Page {page} of {totalPages}</span></span>
      <div className="find-page-controls">
        <button type="button" className="btn btn-outline-green rounded-pill" disabled={loading || page <= 1} onClick={() => onPageChange(page - 1)}><i className="bi bi-chevron-left me-1" />Previous</button>
        <div className="find-page-numbers">{paginationItems.map((item) => typeof item === 'string'
          ? <span className="find-page-ellipsis" key={item}>…</span>
          : <button type="button" key={item} className={item === page ? 'active' : ''} aria-current={item === page ? 'page' : undefined} aria-label={`Page ${item}`} disabled={loading} onClick={() => onPageChange(item)}>{item}</button>)}</div>
        <button type="button" className="btn btn-outline-green rounded-pill" disabled={loading || page >= totalPages} onClick={() => onPageChange(page + 1)}>Next<i className="bi bi-chevron-right ms-1" /></button>
      </div>
    </nav>}
  </section>;
}

function PetDetails({ pet, user, branches, onBack, onApply, applicationSubmitting, onLogin, onGetDirections }) {
  const photos = pet.photos?.length ? pet.photos : pet.photo ? [pet.photo] : [];
  const hasBranchCoordinates = pet.branch_latitude !== null && pet.branch_latitude !== undefined &&
    pet.branch_longitude !== null && pet.branch_longitude !== undefined;
  const [activePhoto, setActivePhoto] = useState(photos[0] || '');
  useEffect(() => setActivePhoto(photos[0] || ''), [pet.id]);
  return <section className="container detail-section">
    <button className="back-link mb-4" onClick={onBack}><i className="bi bi-arrow-left me-2" />Back to pets</button>
    <div className="row g-5">
      <div className="col-lg-6"><div className="detail-photo"><img src={photoUrl(activePhoto || pet.photo) || fallbackPhoto} alt={pet.name} /><span className={`status-label ${pet.status === 'Available' ? 'status-available' : ''}`}>{pet.status}</span></div>{photos.length > 1 && <div className="pet-photo-gallery">{photos.map((photo, index) => <button type="button" className={photo === activePhoto ? 'active' : ''} key={photo} onClick={() => setActivePhoto(photo)} aria-label={`View photo ${index + 1} of ${pet.name}`}><img src={photoUrl(photo)} alt="" /></button>)}</div>}</div>
      <div className="col-lg-6 detail-copy"><span className="eyebrow">A NEW FRIEND AWAITS</span><h1>{pet.name}<span className="gender-chip ms-3">{pet.gender === 'Female' ? '♀' : pet.gender === 'Male' ? '♂' : '?'}</span></h1><p className="detail-subtitle">{pet.breed || pet.type} · {pet.color || 'One of a kind'}</p><p className="detail-subtitle"><i className="bi bi-geo-alt me-1" />{pet.branch_name || 'Shelter branch'}</p>
        <div className="branch-pet-location"><p className="mb-1">{pet.branch_map_address || pet.branch_address || 'Branch address not provided'}</p>{pet.branch_phone && <p className="mb-2"><i className="bi bi-telephone me-1" />{pet.branch_phone}</p>}{hasBranchCoordinates ? <button className="btn btn-sm btn-outline-green rounded-pill" type="button" onClick={() => onGetDirections(pet.branch_id)}><i className="bi bi-sign-turn-right me-1" />Get directions</button> : <small className="text-muted">Directions are not available for this branch yet.</small>}</div>
        <div className="pet-facts"><div><i className="bi bi-cake2" /><span>AGE<strong>{ageLabel(pet.age_months)}</strong></span></div><div><i className="bi bi-rulers" /><span>SIZE<strong>{pet.size}</strong></span></div><div><i className="bi bi-gender-ambiguous" /><span>GENDER<strong>{pet.gender}</strong></span></div></div>
        <h3 className="detail-heading">A little about {pet.name}</h3><p className="detail-paragraph">{pet.description || `${pet.name} is looking forward to meeting a loving family.`}</p>
        <h3 className="detail-heading">Health & care</h3><p className="detail-paragraph">{pet.health_info || 'Our shelter team can share more about this pet’s health and care needs.'}</p>{pet.vaccination_status && <p className="detail-paragraph mb-1">Vaccination: {pet.vaccination_status === 'Yes' ? 'Vaccinated' : pet.vaccination_status === 'No' ? 'Not vaccinated' : 'Unknown'}</p>}{pet.neutered_status && <p className="detail-paragraph">Neutered / spayed: {pet.neutered_status}</p>}
        {pet.rehoming_reason && <><h3 className="detail-heading">Why {pet.name} needs a new home</h3><p className="detail-paragraph">{pet.rehoming_reason}</p></>}
        {pet.health_records?.length > 0 && <div className="record-list mt-3">{pet.health_records.map((r) => <div className="record-row" key={r.id}><i className="bi bi-patch-check text-green" /><div><strong>{r.title}</strong><small>{r.record_type} · {r.record_date}{r.next_due_date ? ` · Due ${r.next_due_date}` : ''}</small></div></div>)}</div>}
        <div className="detail-action">{pet.status === 'Available' ? pet.is_own_pet ? <div className="alert alert-light border mb-0">You cannot apply to adopt a pet you submitted.</div> : user?.role === 'adopter' ? <button className="btn btn-green btn-lg rounded-pill w-100" data-bs-toggle="modal" data-bs-target="#application-modal">Adopt This Pet <i className="bi bi-arrow-right ms-2" /></button> : user ? <div className="alert alert-light border mb-0">Sign in with a standard account to apply for {pet.name}.</div> : <button className="btn btn-green btn-lg rounded-pill w-100" onClick={onLogin}>Adopt This Pet <i className="bi bi-arrow-right ms-2" /></button> : <div className="alert alert-light border mb-0">This pet is not currently accepting applications.</div>}</div>
      </div>
    </div>
    <AdoptionApplicationWizard key={pet.id} pet={pet} user={user} branches={branches} onApply={onApply} submitting={applicationSubmitting} />
  </section>;
}

function AdoptionApplicationWizard({ pet, user, branches, onApply, submitting }) {
  const [step, setStep] = useState(1);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [draft, setDraft] = useState(() => ({
    applicant_full_name: user?.full_name || '',
    applicant_phone: user?.phone || '',
    applicant_email: user?.email || '',
    applicant_address: user?.address || '',
    preferred_branch_id: String(pet.branch_id || ''),
  }));
  const stepNames = ['Personal information','Pet information','Home & living','Pet care','Commitment','Documents','Agreement'];

  function updateField(event) {
    const { name, value } = event.currentTarget;
    setDraft((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  function fieldError(name) {
    return fieldErrors[name] && <div className="invalid-feedback d-block" role="alert">{fieldErrors[name]}</div>;
  }

  function yesNoField(name, label, activeStep) {
    return (
      <div className="col-md-6">
        <label className="form-label" htmlFor={`application-${name}`}>{label}</label>
        <select id={`application-${name}`} className={`form-select${fieldErrors[name] ? ' is-invalid' : ''}`} aria-invalid={fieldErrors[name] ? 'true' : undefined} name={name} defaultValue={draft[name] || ''} required={step === activeStep} onChange={name === 'has_other_pets' ? updateField : undefined}>
          <option value="">Choose one</option><option value="true">Yes</option><option value="false">No</option>
        </select>
        {fieldError(name)}
      </div>
    );
  }

  function documentField(name, label, required) {
    const file = draft[name];
    return (
      <div className="application-document-field">
        <label className="form-label" htmlFor={`application-${name}`}>{label}{required && <span className="text-danger"> *</span>}</label>
        <input id={`application-${name}`} className={`form-control${fieldErrors[name] ? ' is-invalid' : ''}`} aria-invalid={fieldErrors[name] ? 'true' : undefined} type="file" name={name} accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" required={required && !file} onChange={(event) => {
          const selected = event.currentTarget.files?.[0];
          setDraft((current) => ({ ...current, [name]: selected || null }));
          setFieldErrors((current) => {
            if (!current[name]) return current;
            const next = { ...current };
            delete next[name];
            return next;
          });
        }} />
        {fieldError(name)}
        <small className="application-field-hint">JPG, JPEG, PNG, or PDF · maximum 2 MB</small>
        {file && <span className="application-file-name"><i className="bi bi-paperclip me-1" />{file.name}</span>}
      </div>
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const activePanel = form.querySelector(`[data-application-step="${step}"]`);
    const invalid = Array.from(activePanel.querySelectorAll('input,select,textarea'))
      .find((field) => field.willValidate && !field.validity.valid);
    if (invalid) {
      setError('');
      setFieldErrors({ [invalid.name]: getFieldError(invalid) });
      invalid.focus();
      return;
    }

    const formData = new FormData(form);
    const nextDraft = { ...draft };
    Array.from(formData.entries()).forEach(([key, value]) => {
      if (value instanceof File) {
        if (value.name) nextDraft[key] = value;
      } else {
        nextDraft[key] = value;
      }
    });
    if (step === 7) nextDraft.terms_accepted = formData.has('terms_accepted') ? 'true' : 'false';
    setDraft(nextDraft);
    setError('');
    setFieldErrors({});

    if (step < 7) {
      setStep((current) => current + 1);
      return;
    }
    if (!window.confirm(`Submit your adoption application for ${pet.name}?`)) return;

    const submission = new FormData();
    Object.entries(nextDraft).forEach(([key, value]) => {
      if (value === null || value === undefined || value === '') return;
      if (value instanceof File) submission.set(key, value, value.name);
      else submission.set(key, String(value));
    });
    try {
      await onApply(submission);
    } catch (submitError) {
      const details = getSubmitError(submitError, form);
      if (details.field) {
        setFieldErrors({ [details.field]: details.message });
        form.elements.namedItem(details.field)?.focus();
      } else {
        setError(details.message);
      }
    }
  }

  return (
    <div className="modal fade" id="application-modal" tabIndex="-1" aria-labelledby="application-modal-title" aria-hidden="true">
      <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg">
        <div className="modal-content modal-soft">
          <div className="modal-header border-0">
            <div><span className="eyebrow">ADOPTION APPLICATION · STEP {step} OF 7</span><h2 className="modal-title fs-4" id="application-modal-title">{stepNames[step - 1]}</h2></div>
            <button type="button" className="btn-close" data-bs-dismiss="modal" aria-label="Close application" disabled={submitting} />
          </div>
          <div className="application-progress" role="progressbar" aria-label="Application progress" aria-valuemin="1" aria-valuemax="7" aria-valuenow={step}>
            <span style={{ width: `${(step / 7) * 100}%` }} />
          </div>
          <form noValidate onSubmit={handleSubmit} onChange={(event) => {
            const name = event.target.name;
            if (!name) return;
            setError('');
            setFieldErrors((current) => {
              if (!current[name]) return current;
              const next = { ...current };
              delete next[name];
              return next;
            });
          }}>
            <div className="modal-body application-wizard-body">
              {error && <div className="alert alert-danger py-2" role="alert">{error}</div>}

              <section data-application-step="1" hidden={step !== 1}>
                <p className="application-intro">Your details help our team contact you and assess your application. Your account is linked securely to this submission.</p>
                <div className="row g-3">
                  <div className="col-md-6"><label className="form-label" htmlFor="application-full-name">Full name</label><input id="application-full-name" className={`form-control${fieldErrors.applicant_full_name ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.applicant_full_name ? 'true' : undefined} name="applicant_full_name" defaultValue={draft.applicant_full_name} required minLength="2" maxLength="120" />{fieldError('applicant_full_name')}</div>
                  <div className="col-md-3"><label className="form-label" htmlFor="application-age">Age</label><input id="application-age" className={`form-control${fieldErrors.applicant_age ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.applicant_age ? 'true' : undefined} type="number" name="applicant_age" min="18" max="120" required defaultValue={draft.applicant_age || ''} />{fieldError('applicant_age')}</div>
                  <div className="col-md-3"><label className="form-label" htmlFor="application-gender">Gender</label><select id="application-gender" className={`form-select${fieldErrors.applicant_gender ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.applicant_gender ? 'true' : undefined} name="applicant_gender" required defaultValue={draft.applicant_gender || ''}><option value="">Choose</option>{['Female','Male','Non-binary','Other','Prefer not to say'].map((value) => <option key={value}>{value}</option>)}</select>{fieldError('applicant_gender')}</div>
                  <div className="col-md-6"><label className="form-label" htmlFor="application-phone">Contact number</label><input id="application-phone" className={`form-control${fieldErrors.applicant_phone ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.applicant_phone ? 'true' : undefined} type="tel" name="applicant_phone" pattern="[+0-9() .-]{7,30}" minLength="7" maxLength="30" required defaultValue={draft.applicant_phone} />{fieldError('applicant_phone')}</div>
                  <div className="col-md-6"><label className="form-label" htmlFor="application-email">Email address</label><input id="application-email" className={`form-control${fieldErrors.applicant_email ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.applicant_email ? 'true' : undefined} type="email" name="applicant_email" maxLength="150" required defaultValue={draft.applicant_email} />{fieldError('applicant_email')}</div>
                  <div className="col-12"><label className="form-label" htmlFor="application-address">Complete address</label><textarea id="application-address" className={`form-control${fieldErrors.applicant_address ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.applicant_address ? 'true' : undefined} name="applicant_address" rows="2" maxLength="1000" required defaultValue={draft.applicant_address} />{fieldError('applicant_address')}</div>
                  <div className="col-12"><label className="form-label" htmlFor="application-occupation">Occupation</label><input id="application-occupation" className={`form-control${fieldErrors.occupation ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.occupation ? 'true' : undefined} name="occupation" maxLength="120" required defaultValue={draft.occupation || ''} />{fieldError('occupation')}</div>
                </div>
              </section>

              <section data-application-step="2" hidden={step !== 2}>
                <p className="application-intro">Pet details are supplied by the shelter and cannot be changed in your application.</p>
                <div className="row g-3 application-pet-summary">
                  {[['Pet name', pet.name], ['Pet type', ['Dog','Cat'].includes(pet.type) ? pet.type : 'Others'], ['Breed', pet.breed || 'Not specified'], ['Age', ageLabel(pet.age_months)]].map(([label, value]) => <div className="col-sm-6" key={label}><label className="form-label">{label}</label><input className="form-control" readOnly value={value} /></div>)}
                  {branches.length > 0 && <div className="col-12"><label className="form-label" htmlFor="application-preferred-branch">Preferred branch for follow-up</label><select id="application-preferred-branch" className={`form-select${fieldErrors.preferred_branch_id ? ' is-invalid' : ''}`} name="preferred_branch_id" value={draft.preferred_branch_id || String(pet.branch_id || '')} onChange={updateField} required>{branches.filter((branch) => branch.is_active !== false && branch.is_active !== 'f').map((branch) => <option key={branch.id} value={branch.id}>{branch.name}{Number(branch.id) === Number(pet.branch_id) ? ' · pet location' : ''}</option>)}</select>{fieldError('preferred_branch_id')}</div>}
                  <div className="col-12"><label className="form-label" htmlFor="application-reason-for-pet">Reason for choosing this pet</label><textarea id="application-reason-for-pet" className={`form-control${fieldErrors.reason_for_pet ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.reason_for_pet ? 'true' : undefined} name="reason_for_pet" rows="4" minLength="20" maxLength="2000" required defaultValue={draft.reason_for_pet || ''} placeholder={`What makes ${pet.name} a good match for you?`} />{fieldError('reason_for_pet')}</div>
                </div>
              </section>

              <section data-application-step="3" hidden={step !== 3}>
                <p className="application-intro">Tell us about your home environment and the people and pets who live there.</p>
                <div className="row g-3">
                  <div className="col-md-6"><label className="form-label" htmlFor="application-housing">Type of residence</label><select id="application-housing" className={`form-select${fieldErrors.housing_type ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.housing_type ? 'true' : undefined} name="housing_type" required defaultValue={draft.housing_type || ''}><option value="">Choose one</option>{['House','Apartment','Condominium','Other'].map((value) => <option key={value}>{value}</option>)}</select>{fieldError('housing_type')}</div>
                  <div className="col-md-6"><label className="form-label" htmlFor="application-ownership">Home ownership</label><select id="application-ownership" className={`form-select${fieldErrors.home_ownership ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.home_ownership ? 'true' : undefined} name="home_ownership" required defaultValue={draft.home_ownership || ''}><option value="">Choose one</option><option>Owned</option><option>Rented</option></select>{fieldError('home_ownership')}</div>
                  {yesNoField('fenced_yard','Do you have a fenced yard?',3)}
                  <div className="col-md-6"><label className="form-label" htmlFor="application-household">Household members</label><input id="application-household" className={`form-control${fieldErrors.household_members ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.household_members ? 'true' : undefined} type="number" name="household_members" min="1" max="30" required defaultValue={draft.household_members || ''} />{fieldError('household_members')}</div>
                  {yesNoField('household_agrees','Does everyone in your household agree to the adoption?',3)}
                  {yesNoField('has_other_pets','Do you currently have other pets?',3)}
                  {draft.has_other_pets === 'true' && <div className="col-12"><label className="form-label" htmlFor="application-other-pets-details">Specify the type and number of pets</label><textarea id="application-other-pets-details" className={`form-control${fieldErrors.other_pets_details ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.other_pets_details ? 'true' : undefined} name="other_pets_details" rows="2" maxLength="1000" required defaultValue={draft.other_pets_details || ''} onChange={updateField} />{fieldError('other_pets_details')}</div>}
                </div>
              </section>

              <section data-application-step="4" hidden={step !== 4}>
                <p className="application-intro">A realistic care plan helps us make a safe and lasting match.</p>
                <div className="row g-3">
                  {yesNoField('owned_pet_before','Have you owned a pet before?',4)}
                  {yesNoField('currently_has_pets','Do you currently have pets?',4)}
                  <div className="col-md-6"><label className="form-label" htmlFor="application-caregiver">Who will be responsible for daily care?</label><input id="application-caregiver" className={`form-control${fieldErrors.caregiver_name ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.caregiver_name ? 'true' : undefined} name="caregiver_name" maxLength="200" required defaultValue={draft.caregiver_name || ''} />{fieldError('caregiver_name')}</div>
                  <div className="col-md-6"><label className="form-label" htmlFor="application-hours-alone">Hours the pet will be left alone per day</label><input id="application-hours-alone" className={`form-control${fieldErrors.hours_alone ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.hours_alone ? 'true' : undefined} type="number" name="hours_alone" min="0" max="24" required defaultValue={draft.hours_alone ?? ''} />{fieldError('hours_alone')}</div>
                  {yesNoField('can_provide_care','Can you provide food, shelter, and veterinary care?',4)}
                </div>
              </section>

              <section data-application-step="5" hidden={step !== 5}>
                <p className="application-intro">Adoption is a long-term responsibility. Please answer honestly so our team can support you.</p>
                <div className="row g-3">
                  <div className="col-12"><label className="form-label" htmlFor="application-reason">Why do you want to adopt this pet?</label><textarea id="application-reason" className={`form-control${fieldErrors.reason ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.reason ? 'true' : undefined} name="reason" rows="3" minLength="20" maxLength="3000" required defaultValue={draft.reason || ''} />{fieldError('reason')}</div>
                  {yesNoField('willing_medical_care','Are you willing to provide proper medical care?',5)}
                  {yesNoField('lifetime_commitment','Are you willing to care for this pet for its lifetime?',5)}
                  {yesNoField('post_adoption_monitoring','Are you willing to participate in post-adoption monitoring?',5)}
                </div>
              </section>

              <section data-application-step="6" hidden={step !== 6}>
                <p className="application-intro">Upload a clear copy of your valid ID. Documents are stored privately and are only available to you and authorized shelter staff, not pet owners.</p>
                {documentField('valid_id','Valid ID',true)}
                {documentField('proof_of_address','Proof of address (optional)',false)}
                {documentField('home_photo','Photo of home or living area (optional)',false)}
              </section>

              <section data-application-step="7" hidden={step !== 7}>
                <p className="application-declaration">"I hereby confirm that the information I provided is true and correct. I understand that adopting a pet is a lifetime responsibility, and I am willing to provide proper care, shelter, food, and medical attention."</p>
                <div className="form-check application-terms">
                  <input id="application-terms" className={`form-check-input${fieldErrors.terms_accepted ? ' is-invalid' : ''}`} aria-invalid={fieldErrors.terms_accepted ? 'true' : undefined} type="checkbox" name="terms_accepted" value="true" required defaultChecked={draft.terms_accepted === 'true'} />
                  <label className="form-check-label" htmlFor="application-terms">I agree to the adoption terms and conditions.</label>
                </div>
                {fieldError('terms_accepted')}
                <p className="application-intro mt-3 mb-0">For owner-submitted pets, the pet owner may review your name, contact details, and adoption suitability answers. Identity documents remain private to you and authorized shelter staff.</p>
                <p className="application-intro mt-3 mb-0">You can follow application progress and public updates from your My Applications page.</p>
              </section>
            </div>
            <div className="modal-footer border-0 application-wizard-footer">
              <button className="btn btn-light rounded-pill px-4" type="button" data-bs-dismiss="modal" disabled={submitting}>Cancel</button>
              {step > 1 && <button className="btn btn-outline-green rounded-pill px-4" type="button" onClick={() => { setError(''); setStep((current) => current - 1); }} disabled={submitting}>Back</button>}
              <button className="btn btn-green rounded-pill px-4" type="submit" disabled={submitting}>
                {submitting ? <><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Submitting...</> : step === 7 ? 'Submit application' : <>Next <i className="bi bi-arrow-right ms-1" /></>}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

function AuthPage({ mode, busy, onSubmit, onSwitch, onVerifyEmail, onForgotPassword }) {
  const register = mode === 'register';
  const emailInput = useRef(null);
  const [verificationError, setVerificationError] = useState('');

  async function requestVerification() {
    const field = emailInput.current;
    if (!field?.checkValidity()) {
      setVerificationError(getFieldError(field));
      field?.focus();
      return;
    }
    setVerificationError('');
    try {
      const result = await onVerifyEmail(field.value);
      if (result !== true) setVerificationError(result?.message || 'We could not send a verification code. Please try again.');
    } catch (error) {
      setVerificationError(getSubmitError(error).message);
    }
  }

  return (
    <section className="auth-section container">
      <div className="auth-art">
        <img src="https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=1000&q=85" alt="A dog enjoying a walk" />
        <div className="auth-art-copy"><span className="eyebrow">A HOME FOR EVERY HEART</span><h2>Love has four paws.</h2><p>There’s a wonderful friend waiting to meet you.</p></div>
      </div>
      <div className="auth-form-wrap">
        <span className="eyebrow">{register ? 'WELCOME TO OUR FAMILY' : 'WELCOME BACK'}</span>
        <h1>{register ? 'Create your account' : 'Sign in to continue'}</h1>
        <p className="text-muted mb-4">{register ? 'Join our community and find your new best friend.' : 'Your next chapter with a new friend starts here.'}</p>
        <ValidatedForm onSubmit={(event) => onSubmit(event, mode)}>
          {register && <>
            <ValidatedField label="Full name"><input className="form-control mb-3" name="full_name" required maxLength="120" autoComplete="name" placeholder="Your name" /></ValidatedField>
          </>}
          <ValidatedField label="Email address" externalError={verificationError}><input ref={emailInput} className="form-control mb-3" name="email" type="email" required autoComplete="email" placeholder="you@example.com" onChange={() => setVerificationError('')} /></ValidatedField>
          {register && <>
            <PhoneFields label="Contact number" required />
            <ValidatedField label="Address (optional)"><input className="form-control mb-3" name="address" autoComplete="street-address" placeholder="Your city or address" /></ValidatedField>
          </>}
          <ValidatedField label="Password"><input className="form-control mb-4" name="password" type="password" minLength="8" required autoComplete={register ? 'new-password' : 'current-password'} placeholder={register ? 'At least 8 characters' : 'Your password'} /></ValidatedField>
          {!register && <button className="btn btn-link d-block ms-auto mb-3 p-0" type="button" onClick={onForgotPassword}>Forgot Password?</button>}
          {register && <>
            <ValidatedField label="Confirm password"><input className="form-control mb-4" name="confirm_password" type="password" minLength="8" required autoComplete="new-password" placeholder="Re-enter your password" /></ValidatedField>
            <details className="auth-terms-details">
              <summary>Read the Terms and Conditions</summary>
              <p>By creating an account, you agree to:</p>
              <ul>
                <li>Provide accurate information and keep your contact details current.</li>
                <li>Use your account for your own pet adoption activity and not impersonate another person.</li>
                <li>Understand that an account or application does not guarantee an adoption; applications are reviewed by shelter staff.</li>
                <li>Allow your account and application information to be used for account administration and adoption processing, and viewed by authorized shelter staff.</li>
              </ul>
            </details>
            <ValidatedField label="I agree to the Terms and Conditions."><input className="form-check-input" type="checkbox" name="terms_accepted" value="true" required /></ValidatedField>
          </>}
          <button className="btn btn-green btn-lg rounded-pill w-100" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'} <i className="bi bi-arrow-right ms-2" /></button>
        </ValidatedForm>
        {!register && <button className="btn btn-link d-block mx-auto mt-3" type="button" disabled={busy} onClick={requestVerification}>{busy ? 'Please wait…' : 'Need to verify your email?'}</button>}
        <p className="auth-switch">{register ? 'Already part of the family?' : 'New to Happy Tails?'} <button onClick={() => onSwitch(register ? 'login' : 'register')}>{register ? 'Sign in' : 'Create an account'}</button></p>
      </div>
    </section>
  );
}

function maskEmail(email) {
  const [local = '', domain = ''] = email.split('@');
  const [host = '', ...suffix] = domain.split('.');
  return `${local.slice(0, 1)}${'*'.repeat(Math.max(3, local.length - 1))}@${host.slice(0, 1)}${'*'.repeat(Math.max(2, host.length - 1))}${suffix.length ? `.${suffix.join('.')}` : ''}`;
}

function PasswordRecoveryPage({
  stage,
  email,
  busy,
  cooldownUntil,
  onRequest,
  onVerify,
  onReset,
  onBack,
  onBackToRequest,
}) {
  const [emailValue, setEmailValue] = useState(email);
  const [emailError, setEmailError] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [now, setNow] = useState(Date.now());
  const remaining = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));

  useEffect(() => {
    if (stage !== 'forgot-password-code') return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  async function submitEmail(event) {
    event.preventDefault();
    const normalizedEmail = emailValue.trim().toLowerCase();
    if (!normalizedEmail) {
      setEmailError('Please enter your email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setEmailError('Please enter a valid email address.');
      return;
    }
    setEmailError('');
    try {
      await onRequest(normalizedEmail);
      setEmailValue(normalizedEmail);
      setCode('');
      setCodeError('');
    } catch (error) {
      setEmailError(getSubmitError(error).message);
    }
  }

  async function submitCode(event) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setCodeError('Enter the 6-digit verification code.');
      return;
    }
    setCodeError('');
    try {
      await onVerify(code);
    } catch (error) {
      setCodeError(getSubmitError(error).message);
    }
  }

  async function submitNewPassword(event) {
    event.preventDefault();
    let valid = true;
    if (!password) {
      setPasswordError('Please enter a new password.');
      valid = false;
    } else if (password.length < 8 || password.length > 200 ||
      !/[a-z]/.test(password) || !/[A-Z]/.test(password) ||
      !/\d/.test(password) || !/[^a-zA-Z0-9]/.test(password)) {
      setPasswordError('Use at least 8 characters with uppercase and lowercase letters, a number, and a special character.');
      valid = false;
    }
    if (!confirmPassword) {
      setConfirmError('Please confirm your new password.');
      valid = false;
    } else if (password !== confirmPassword) {
      setConfirmError('Passwords do not match.');
      valid = false;
    }
    if (!valid) return;

    setPasswordError('');
    setConfirmError('');
    try {
      await onReset(password, confirmPassword);
    } catch (error) {
      const message = getSubmitError(error).message;
      if (/passwords do not match/i.test(message)) setConfirmError(message);
      else setPasswordError(message);
    }
  }

  if (stage === 'forgot-password-code') {
    return <section className="container page-section verification-section">
      <div className="verification-card">
        <div className="verification-icon"><i className="bi bi-shield-lock" aria-hidden="true" /></div>
        <span className="eyebrow">ACCOUNT RECOVERY</span>
        <h1>Check your email</h1>
        <p className="text-muted">If an account exists for this address, a reset code has been sent.</p>
        <p className="verification-email">{maskEmail(email)}</p>
        <form noValidate onSubmit={submitCode}>
          <label className="form-label d-block text-start" htmlFor="password-reset-code">6-digit verification code</label>
          <input
            id="password-reset-code"
            className={`form-control text-center${codeError ? ' is-invalid' : ''}`}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength="6"
            value={code}
            aria-invalid={codeError ? 'true' : undefined}
            aria-describedby={codeError ? 'password-reset-code-error' : undefined}
            onChange={(event) => {
              setCode(event.target.value.replace(/\D/g, '').slice(0, 6));
              setCodeError('');
            }}
          />
          {codeError && <div className="invalid-feedback d-block text-start" id="password-reset-code-error" role="alert">{codeError}</div>}
          <button className="btn btn-green btn-lg rounded-pill w-100 mt-3" type="submit" disabled={busy || code.length !== 6}>
            {busy ? 'Please wait…' : 'Verify code'}
          </button>
        </form>
        <div className="verification-resend">
          <button className="btn btn-outline-green rounded-pill px-4" type="button" disabled={busy || remaining > 0} onClick={submitEmail}>
            {busy ? 'Sending…' : 'Resend code'}
          </button>
          <span>{remaining > 0 ? `You can request another code in ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}.` : 'You can request another code now.'}</span>
        </div>
        <button className="btn btn-link mt-3" type="button" onClick={onBackToRequest}>Use a different email</button>
      </div>
    </section>;
  }

  return <section className="auth-section container">
    <div className="auth-art">
      <img src="https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=1000&q=85" alt="A dog enjoying a walk" />
      <div className="auth-art-copy"><span className="eyebrow">A HOME FOR EVERY HEART</span><h2>Love has four paws.</h2><p>There’s a wonderful friend waiting to meet you.</p></div>
    </div>
    <div className="auth-form-wrap">
      <span className="eyebrow">ACCOUNT RECOVERY</span>
      <h1>{stage === 'forgot-password-new' ? 'Create a new password' : 'Forgot your password?'}</h1>
      <p className="text-muted mb-4">{stage === 'forgot-password-new'
        ? 'Choose a strong password you have not used for this account.'
        : 'Enter your email and we’ll send a verification code if an account exists.'}</p>
      {stage === 'forgot-password' ? <form noValidate onSubmit={submitEmail}>
        <label className="form-label" htmlFor="recovery-email">Email address</label>
        <input
          id="recovery-email"
          className={`form-control mb-2${emailError ? ' is-invalid' : ''}`}
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength="150"
          value={emailValue}
          aria-invalid={emailError ? 'true' : undefined}
          aria-describedby={emailError ? 'recovery-email-error' : undefined}
          onChange={(event) => {
            setEmailValue(event.target.value);
            setEmailError('');
          }}
        />
        {emailError && <div className="invalid-feedback d-block mb-3" id="recovery-email-error" role="alert">{emailError}</div>}
        <button className="btn btn-green btn-lg rounded-pill w-100 mt-3" type="submit" disabled={busy}>
          {busy ? 'Please wait…' : 'Send verification code'}
        </button>
        <button className="btn btn-link d-block mx-auto mt-3" type="button" onClick={onBack}>Return to sign in</button>
      </form> : <form noValidate onSubmit={submitNewPassword}>
        <label className="form-label" htmlFor="new-password">New password</label>
        <span className="password-control mb-2">
          <input
            id="new-password"
            className={`form-control${passwordError ? ' is-invalid' : ''}`}
            type={passwordVisible ? 'text' : 'password'}
            autoComplete="new-password"
            maxLength="200"
            value={password}
            aria-invalid={passwordError ? 'true' : undefined}
            aria-describedby={passwordError ? 'new-password-error' : undefined}
            onChange={(event) => {
              setPassword(event.target.value);
              setPasswordError('');
              if (confirmPassword) setConfirmError('');
            }}
          />
          <button type="button" className="password-toggle" aria-label={passwordVisible ? 'Hide password' : 'Show password'} aria-pressed={passwordVisible} onClick={() => setPasswordVisible((visible) => !visible)}>
            <i className={`bi ${passwordVisible ? 'bi-eye-slash' : 'bi-eye'}`} aria-hidden="true" />
          </button>
        </span>
        {passwordError && <div className="invalid-feedback d-block mb-3" id="new-password-error" role="alert">{passwordError}</div>}
        <label className="form-label mt-3" htmlFor="confirm-new-password">Confirm new password</label>
        <span className="password-control mb-2">
          <input
            id="confirm-new-password"
            className={`form-control${confirmError ? ' is-invalid' : ''}`}
            type={confirmVisible ? 'text' : 'password'}
            autoComplete="new-password"
            maxLength="200"
            value={confirmPassword}
            aria-invalid={confirmError ? 'true' : undefined}
            aria-describedby={confirmError ? 'confirm-new-password-error' : undefined}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              setConfirmError('');
            }}
          />
          <button type="button" className="password-toggle" aria-label={confirmVisible ? 'Hide password' : 'Show password'} aria-pressed={confirmVisible} onClick={() => setConfirmVisible((visible) => !visible)}>
            <i className={`bi ${confirmVisible ? 'bi-eye-slash' : 'bi-eye'}`} aria-hidden="true" />
          </button>
        </span>
        {confirmError && <div className="invalid-feedback d-block mb-3" id="confirm-new-password-error" role="alert">{confirmError}</div>}
        <button className="btn btn-green btn-lg rounded-pill w-100 mt-3" type="submit" disabled={busy}>
          {busy ? 'Saving password…' : 'Reset password'}
        </button>
      </form>}
    </div>
  </section>;
}

function EmailVerificationPage({ email, purpose, busy, cooldownUntil, onVerify, onResend, onBack }) {
  const [digits, setDigits] = useState(Array(6).fill(''));
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const inputs = useRef([]);
  const remaining = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));
  const code = digits.join('');

  useEffect(() => {
    inputs.current[0]?.focus();
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  function changeDigit(index, value) {
    const digit = value.replace(/\D/g, '').slice(-1);
    const next = [...digits];
    next[index] = digit;
    setDigits(next);
    setError('');
    if (digit && index < 5) inputs.current[index + 1]?.focus();
  }

  function handlePaste(event) {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    event.preventDefault();
    setDigits(Array.from({ length: 6 }, (_, index) => pasted[index] || ''));
    inputs.current[Math.min(pasted.length, 5)]?.focus();
  }

  function handleKeyDown(index, event) {
    if (event.key === 'Backspace' && !digits[index] && index > 0) inputs.current[index - 1]?.focus();
    if (event.key === 'ArrowLeft' && index > 0) inputs.current[index - 1]?.focus();
    if (event.key === 'ArrowRight' && index < 5) inputs.current[index + 1]?.focus();
  }

  async function submitCode(event) {
    event.preventDefault();
    try {
      const result = await onVerify(code);
      setError(result === true ? '' : result?.message || 'We could not verify this code. Please try again.');
    } catch (verificationError) {
      setError(getSubmitError(verificationError).message);
    }
  }

  return <section className="container page-section verification-section">
    <div className="verification-card">
      <div className="verification-icon"><i className="bi bi-envelope-check" aria-hidden="true" /></div>
      <span className="eyebrow">ONE LAST STEP</span>
      <h1>Verify Your Email Address</h1>
      <p className="text-muted">{purpose === 'email_change'
        ? "We've sent a 6-digit verification code to your new email address. Enter it to update your account email."
        : "We've sent a 6-digit verification code to your email address. Please enter the code to complete your registration."}</p>
      {email && <p className="verification-email">{email}</p>}
      <form noValidate onSubmit={submitCode}>
        <div className="verification-code-inputs" onPaste={handlePaste}>
          {Array.from({ length: 6 }, (_, index) => (
            <input
              key={index}
              ref={(input) => { inputs.current[index] = input; }}
              type="text"
              inputMode="numeric"
              autoComplete={index === 0 ? 'one-time-code' : 'off'}
              aria-label={`Verification code digit ${index + 1}`}
              value={digits[index]}
              maxLength="1"
              pattern="[0-9]"
              aria-invalid={error ? 'true' : undefined}
              className={error ? 'is-invalid' : ''}
              required
              onChange={(event) => changeDigit(index, event.target.value)}
              onKeyDown={(event) => handleKeyDown(index, event)}
              onFocus={(event) => event.target.select()}
            />
          ))}
        </div>
        <button className="btn btn-green btn-lg rounded-pill w-100 mt-4" type="submit" disabled={busy || code.length !== 6}>
          {busy ? <><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Please wait…</> : 'Verify Email'}
        </button>
        {error && <div className="invalid-feedback d-block text-start mt-2" role="alert">{error}</div>}
      </form>
      <div className="verification-resend">
        <button className="btn btn-outline-green rounded-pill px-4" type="button" disabled={busy || remaining > 0} onClick={async () => {
          try {
            const result = await onResend();
            if (result === true) {
              setError('');
              setDigits(Array(6).fill(''));
              setNow(Date.now());
              inputs.current[0]?.focus();
            } else {
              setError(result?.message || 'We could not send a new verification code. Please try again.');
            }
          } catch (resendError) {
            setError(getSubmitError(resendError).message);
          }
        }}>{busy ? 'Sending…' : 'Resend Code'}</button>
        <span>{remaining > 0 ? `You can request another code in ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}.` : 'You can request another code now.'}</span>
      </div>
      <button className="btn btn-link mt-3" type="button" onClick={onBack}>{purpose === 'email_change' ? 'Return to profile settings' : 'Return to registration'}</button>
    </div>
  </section>;
}

function Dashboard({ user, stats, applications, history, ownerPets, onReview, onView, onNavigate, onEditPet, onRespondPet }) {
  if (user.role === 'adopter') {
    const inquiries = applications.filter((application) => application.is_owner_inquiry);
    const submittedApplications = applications.filter((application) => !application.is_owner_inquiry);
    return <section className="container page-section">
      <div className="page-title"><div><span className="eyebrow">YOUR HAPPY TAILS DASHBOARD</span><h1>Welcome, {user.full_name.split(' ')[0]}</h1><p>Manage your adoption applications and pets listed for rehoming in one place.</p></div><div className="d-flex flex-wrap gap-2"><button className="btn btn-outline-green rounded-pill px-4" onClick={() => onNavigate('pets')}>Browse pets</button><button className="btn btn-green rounded-pill px-4" onClick={() => onNavigate('owner-pets')}>My listed pets</button></div></div>
      <div className="row g-4 mb-5">
        <div className="col-sm-6 col-xl-3"><MetricCard icon="bi-card-checklist" label="My applications" value={submittedApplications.length} /></div>
        <div className="col-sm-6 col-xl-3"><MetricCard icon="bi-hourglass-split" label="Applications in review" value={submittedApplications.filter((application) => ['Pending','Under Review','For Interview'].includes(application.status)).length} /></div>
        <div className="col-sm-6 col-xl-3"><MetricCard icon="bi-house-heart" label="My listed pets" value={ownerPets.length} /></div>
        <div className="col-sm-6 col-xl-3"><MetricCard icon="bi-chat-heart" label="Adoption inquiries" value={inquiries.length} /></div>
      </div>
      <div className="section-heading"><div><h2 className="subsection-title">My adoption applications</h2><p>Track progress on the pets you have applied to adopt.</p></div><button className="btn btn-link text-green" onClick={() => onNavigate('applications')}>View all</button></div>
      <ApplicationsTable applications={submittedApplications.slice(0, 5)} role={user.role} onView={onView} />
      <div className="section-heading mt-5"><div><h2 className="subsection-title">My listed pets</h2><p>Check approval status and manage your rehoming submissions.</p></div><button className="btn btn-outline-green rounded-pill" onClick={() => onNavigate('owner-pets')}>View all</button></div>
      <OwnerPetList pets={ownerPets.slice(0, 4)} onEdit={onEditPet} onRespond={onRespondPet} />
      <div className="section-heading mt-5"><div><h2 className="subsection-title">Inquiries received</h2><p>Applications from people interested in pets you listed.</p></div><button className="btn btn-link text-green" onClick={() => onNavigate('applications')}>View all</button></div>
      <ApplicationsTable applications={inquiries.slice(0, 5)} role={user.role} onView={onView} />
      <h2 className="subsection-title mt-5">Your adoption history</h2>{history.length ? <div className="row g-3">{history.map((item) => <div className="col-md-6" key={item.id}><div className="history-card"><img src={photoUrl(item.photo) || fallbackPhoto} alt={item.pet_name} /><div><span className="eyebrow">ADOPTED {item.adoption_date}</span><h3>{item.pet_name}</h3><p>Forever home found. Thank you for adopting!</p></div><i className="bi bi-heart-fill text-green ms-auto" /></div></div>)}</div> : <EmptyState title="Your next best friend is out there" text="Browse the pets waiting to be adopted and start your journey." compact />}
    </section>;
  }
  return (
    <section className="container page-section">
      <div className="page-title">
        <div>
          <span className="eyebrow">{user.role === 'admin' ? 'SYSTEM OVERVIEW' : 'SHELTER WORKSPACE'}</span>
          <h1>{user.role === 'admin' ? 'Administrator dashboard' : user.role === 'investigator' ? 'Investigator dashboard' : 'Staff dashboard'}</h1>
          <p>Welcome, {user.full_name}. Here’s what’s happening at the shelter.</p>
        </div>
        <div className="d-flex gap-2">
          <button className="btn btn-outline-green rounded-pill" onClick={() => onNavigate('applications')}>Applications</button>
          <button className="btn btn-green rounded-pill" onClick={() => onNavigate('manage-pets')}>Manage pets</button>
        </div>
      </div>
      <div className="row g-4 mb-5">
        {[['bi-heart', 'Pets in care', stats.pets || 0], ['bi-house-heart', 'Available pets', stats.available || 0], ['bi-hourglass-split', 'Open applications', stats.open_applications || 0], ['bi-stars', 'Successful adoptions', stats.adoptions || 0]].map(([icon, label, value]) => <div className="col-sm-6 col-xl-3" key={label}><MetricCard icon={icon} label={label} value={value} /></div>)}
      </div>
      {user.role === 'admin' && (
        <>
          <div className="admin-shortcuts">
            <button className="shortcut-card" onClick={() => onNavigate('users')}><i className="bi bi-people" /><span><strong>Manage accounts</strong><small>{stats.adopters || 0} adopter accounts</small></span><i className="bi bi-arrow-right ms-auto" /></button>
            <button className="shortcut-card" onClick={() => onNavigate('activity')}><i className="bi bi-activity" /><span><strong>System activity</strong><small>View recent account and shelter actions</small></span><i className="bi bi-arrow-right ms-auto" /></button>
            <button className="shortcut-card" onClick={() => onNavigate('analytics')}><i className="bi bi-graph-up" /><span><strong>Analytics & reports</strong><small>Explore trends and download reports</small></span><i className="bi bi-arrow-right ms-auto" /></button>
          </div>
        </>
      )}
      <div className="section-heading mt-5">
        <div><h2 className="subsection-title">Recent applications</h2><p>Review and update adoption requests.</p></div>
        <button className="btn btn-link text-green" onClick={() => onNavigate('applications')}>View all <i className="bi bi-arrow-right" /></button>
      </div>
      <ApplicationsTable applications={applications.slice(0, 5)} role={user.role} onReview={onReview} onView={onView} />
    </section>
  );
}

function AdminAnalytics({ analytics }) {
  const countFor = (rows, key, label) => Number(rows.find((row) => row[key] === label)?.count || 0);
  const userRows = ['adopter', 'staff', 'investigator', 'admin'].map((role) => ({
    label: role === 'adopter' ? 'Regular User' : `${role[0].toUpperCase()}${role.slice(1)}`,
    value: countFor(analytics.users_by_role, 'role', role),
  }));
  const petStatusRows = ['Available', 'Pending Adoption', 'Adopted'].map((status) => ({
    label: status,
    value: countFor(analytics.pets_by_status, 'status', status),
  }));
  const petTypeRows = ['Dog', 'Cat', 'Rabbit', 'Bird', 'Other'].map((type) => ({
    label: type,
    value: countFor(analytics.pets_by_type, 'type', type),
  }));
  const applicationRows = ['Pending', 'Under Review', 'For Interview', 'Approved', 'Rejected', 'Completed'].map((status) => ({
    label: status,
    value: countFor(analytics.applications_by_status, 'status', status),
  }));

  return (
    <section className="analytics-section" aria-labelledby="analytics-title">
      <div className="section-heading">
        <div><span className="eyebrow">ALL-TIME PLATFORM DATA</span><h2 className="subsection-title" id="analytics-title">Platform analytics</h2><p>Complete account, pet, and adoption activity across the shelter.</p></div>
      </div>
      <div className="row g-3 mb-4">
        {[
          ['bi-people', 'Total accounts', analytics.totals.users],
          ['bi-person-check', 'Active accounts', analytics.totals.active_users],
          ['bi-card-checklist', 'All applications', analytics.totals.applications],
        ].map(([icon, label, value]) => <div className="col-sm-4" key={label}><MetricCard icon={icon} label={label} value={value} /></div>)}
      </div>
      <div className="row g-3">
        <div className="col-lg-6"><AnalyticsBreakdown title="Accounts by role" rows={userRows} /></div>
        <div className="col-lg-6"><AnalyticsBreakdown title="Pets by availability" rows={petStatusRows} /></div>
        <div className="col-lg-6"><AnalyticsBreakdown title="Pet population by type" rows={petTypeRows} /></div>
        <div className="col-lg-6"><AnalyticsBreakdown title="Applications by outcome" rows={applicationRows} /></div>
        <div className="col-12"><MonthlyAnalytics months={analytics.monthly} /></div>
      </div>
    </section>
  );
}

function AnalyticsBreakdown({ title, rows }) {
  const maxValue = Math.max(...rows.map((row) => row.value), 0);
  return (
    <article className="analytics-card">
      <h3>{title}</h3>
      <div className="analytics-bars">
        {rows.map((row) => (
          <div className="analytics-bar-row" key={row.label}>
            <div className="analytics-bar-label"><span>{row.label}</span><strong>{row.value}</strong></div>
            <div className="analytics-bar-track" aria-hidden="true"><span style={{ width: `${maxValue ? (row.value / maxValue) * 100 : 0}%` }} /></div>
          </div>
        ))}
      </div>
    </article>
  );
}

function MonthlyAnalytics({ months }) {
  const maxValue = Math.max(...months.flatMap((month) => [month.applications, month.adoptions]), 0);
  return (
    <article className="analytics-card monthly-analytics">
      <div className="monthly-analytics-heading">
        <div><h3>Applications and adoptions</h3><p>Monthly activity · last 6 months</p></div>
        <div className="analytics-legend"><span><i className="legend-applications" />Applications</span><span><i className="legend-adoptions" />Adoptions</span></div>
      </div>
      <div className="monthly-bars">
        {months.map((month) => (
          <div className="monthly-bar-group" key={month.month}>
            <div className="monthly-bar-values">
              <span className="monthly-bar applications" style={{ height: `${maxValue ? Math.max((month.applications / maxValue) * 100, month.applications ? 5 : 0) : 0}%` }} title={`${month.applications} applications`} />
              <span className="monthly-bar adoptions" style={{ height: `${maxValue ? Math.max((month.adoptions / maxValue) * 100, month.adoptions ? 5 : 0) : 0}%` }} title={`${month.adoptions} adoptions`} />
            </div>
            <strong>{new Date(`${month.month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</strong>
          </div>
        ))}
      </div>
      <div className="monthly-counts">
        {months.map((month) => <div key={month.month}><strong>{new Date(`${month.month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'short' })}</strong><span>{month.applications} applications</span><span>{month.adoptions} adoptions</span></div>)}
      </div>
    </article>
  );
}

function ApplicationsPage({ applications, role, filters, onFiltersChange, onView, onDownloadPdf, pdfBusy }) {
  const [searchText, setSearchText] = useState(filters.search);
  useEffect(() => setSearchText(filters.search), [filters.search]);
  const managed = ['staff','investigator','branch_admin','admin'].includes(role);

  return (
    <section className="container page-section">
      <div className="page-title">
        <div><span className="eyebrow">ADOPTION JOURNEY</span><h1>{managed ? 'Adoption applications' : 'My applications and inquiries'}</h1><p>{managed ? 'Review applicants, documents, interviews, and adoption decisions.' : 'Track your applications and see inquiries received for pets you listed.'}</p></div>
      </div>
      {managed && (
        <form className="application-filters" onSubmit={(event) => { event.preventDefault(); onFiltersChange({ ...filters, search: searchText.trim() }); }}>
          <div className="application-search">
            <label className="form-label" htmlFor="application-search">Search applications</label>
            <input id="application-search" className="form-control" value={searchText} onChange={(event) => setSearchText(event.target.value)} maxLength="100" placeholder="Applicant name or application ID" />
          </div>
          <div className="application-status-filter">
            <label className="form-label" htmlFor="application-status-filter">Status</label>
            <select id="application-status-filter" className="form-select" value={filters.status} onChange={(event) => onFiltersChange({ ...filters, status: event.target.value })}>
              <option value="">All statuses</option>{['Pending','Under Review','For Interview','Approved','Rejected','Completed'].map((status) => <option key={status}>{status}</option>)}
            </select>
          </div>
          <button className="btn btn-outline-green rounded-pill px-4" type="submit">Search</button>
          <button className="btn btn-light rounded-pill px-4" type="button" onClick={() => { setSearchText(''); onFiltersChange({ search: '', status: '' }); }}>Reset</button>
        </form>
      )}
      <ApplicationsTable applications={applications} role={role} onView={onView} onDownloadPdf={onDownloadPdf} pdfBusy={pdfBusy} />
    </section>
  );
}

function NotificationsPage({ notifications, onOpen, onMarkRead, onMarkAllRead }) {
  const unread = notifications.filter((notification) => !notification.read_at).length;
  return <section className="container page-section">
    <div className="page-title"><div><span className="eyebrow">ACCOUNT UPDATES</span><h1>Notifications</h1><p>{unread ? `${unread} unread update${unread === 1 ? '' : 's'}` : 'You are all caught up.'}</p></div>{unread > 0 && <button className="btn btn-outline-green rounded-pill" type="button" onClick={onMarkAllRead}>Mark all as read</button>}</div>
    {!notifications.length ? <EmptyState title="No notifications yet" text="Updates about adoption inquiries and applications will appear here." /> : <div className="notification-list">{notifications.map((notification) => <article className={`notification-card${notification.read_at ? '' : ' notification-unread'}`} key={notification.id}>
      <div className="notification-icon"><i className={`bi ${notification.read_at ? 'bi-envelope-open' : 'bi-envelope-heart'}`} /></div>
      <div className="notification-copy"><strong>{notification.title || 'Account update'}</strong><span>{notification.message}</span><small>{notification.application_code ? `${notification.application_code} · ` : ''}{notification.pet_name}</small><time>{new Date(notification.created_at).toLocaleString()}</time></div>
      <div className="d-flex flex-wrap gap-2"><button className="btn btn-outline-green rounded-pill" type="button" onClick={() => onOpen(notification)}>{notification.event_type === 'pet_record_archived' ? 'View update' : notification.read_at ? 'View' : 'Review'} <i className="bi bi-arrow-right ms-1" /></button>{!notification.read_at && <button className="btn btn-sm btn-light rounded-pill" type="button" onClick={() => onMarkRead(notification)}>Mark as read</button>}</div>
    </article>)}</div>}
  </section>;
}

function ApplicationsTable({ applications, role, onView, onDownloadPdf, pdfBusy }) {
  const managed = ['staff','investigator','branch_admin','admin'].includes(role);
  return (
    <div className="table-card">
      <div className="table-responsive">
        <table className="table align-middle mb-0">
          <thead><tr><th>Application ID</th><th>Pet</th>{managed && <th>Applicant</th>}<th>Submitted</th><th>Last updated</th><th>Status</th><th>Details</th></tr></thead>
          <tbody>
            {applications.map((app) => (
              <tr key={app.id}>
                <td><span className="application-code">{app.application_code || `APP-${String(app.id).padStart(6, '0')}`}</span></td>
                <td><div className="table-pet"><img src={photoUrl(app.pet_photo) || fallbackPhoto} alt="" /><span><strong>{app.pet_name}</strong><small>{app.is_owner_inquiry ? 'Inquiry for your listed pet' : `${app.housing_type || ''}${app.has_other_pets === true || app.has_other_pets === 't' ? ' · Other pets' : ''}`}</small></span></div></td>
                {managed && <td><strong>{app.adopter_name}</strong><small className="d-block text-muted">{app.adopter_email}{app.adopter_phone ? ` · ${app.adopter_phone}` : ''}</small></td>}
                <td>{new Date(app.created_at).toLocaleDateString()}</td>
                <td>{new Date(app.updated_at || app.created_at).toLocaleDateString()}</td>
                <td><StatusBadge status={app.status} /></td>
                <td><div className="d-flex flex-wrap gap-2"><button className="btn btn-sm btn-outline-green rounded-pill" type="button" onClick={() => onView(app.id)}>View details</button>{['admin','branch_admin'].includes(role) && <button className="btn btn-sm btn-light rounded-pill" type="button" disabled={Boolean(pdfBusy)} onClick={() => onDownloadPdf(app.id)}>{pdfBusy === `application:${app.id}` ? <><span className="spinner-border spinner-border-sm me-1" role="status" />Generating…</> : <><i className="bi bi-file-earmark-pdf me-1" />Download PDF</>}</button>}</div></td>
              </tr>
            ))}
            {!applications.length && <tr><td colSpan={managed ? 7 : 6}><EmptyState title="No applications found" text={managed ? 'Try another search or status filter.' : 'Applications you submit and inquiries on your listed pets will appear here.'} compact /></td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OwnerPetsPage({ pets, applications, onAdd, onEdit, onRespond, onViewApplications }) {
  return <section className="container page-section">
    <div className="page-title"><div><span className="eyebrow">YOUR PETS</span><h1>My listed pets</h1><p>Track review status, edit submissions, and follow adoption inquiries.</p></div><div className="d-flex flex-wrap gap-2"><button className="btn btn-outline-green rounded-pill px-4" onClick={onViewApplications}>Adoption inquiries ({applications.length})</button><button className="btn btn-green rounded-pill px-4" onClick={onAdd}><i className="bi bi-plus-lg me-2" />Rehome a pet</button></div></div>
    <OwnerPetList pets={pets} onEdit={onEdit} onRespond={onRespond} />
  </section>;
}

function OwnerPetList({ pets, onEdit, onRespond }) {
  if (!pets.length) return <EmptyState title="No pet submissions yet" text="Submit your pet's details and our admin team will review them before they appear in public listings." />;
  return <div className="row g-4">{pets.map((pet) => {
    const status = pet.status === 'Adopted' ? 'Adopted'
      : pet.review_status === 'Approved' ? (pet.status === 'Available' ? 'Available' : 'Approved')
        : pet.review_status;
    return <div className="col-md-6 col-xl-4" key={pet.id}><article className="owner-pet-card">
      <img className="owner-pet-photo" src={photoUrl(pet.photo) || fallbackPhoto} alt={pet.name} />
      <div className="owner-pet-content"><div className="d-flex justify-content-between align-items-start gap-2"><div><span className="eyebrow">{pet.type} · {pet.breed || 'Breed not specified'}</span><h2>{pet.name}</h2></div><StatusBadge status={status} /></div>
        <p>{pet.description}</p>
        {pet.review_note && <div className="owner-review-note"><strong>Admin note</strong><span>{pet.review_note}</span></div>}
        {pet.review_status === 'Needs More Information' && <div className="submission-response-alert">
          <strong><i className="bi bi-exclamation-circle-fill me-2" />Action needed from you</strong>
          <span>{pet.review_note}</span>
          <button className="btn btn-sm btn-green rounded-pill align-self-start mt-2" type="button" onClick={() => onRespond(pet)}>Add Requested Information</button>
        </div>}
        {pet.review_status === 'Resubmitted for Review' && <p className="submission-waiting"><i className="bi bi-hourglass-split me-2" />Your response has been sent and is waiting for admin review.</p>}
        {pet.history?.length > 0 && <details className="submission-history-details"><summary>Submission history ({pet.history.length})</summary><PetSubmissionTimeline history={pet.history} /></details>}
        <div className="d-flex justify-content-between align-items-center mt-3"><small className="text-muted">{ageLabel(pet.age_months)} · {pet.gender} · {pet.size}</small><button className="btn btn-sm btn-outline-green rounded-pill" type="button" disabled={pet.status === 'Adopted' || ['Needs More Information','Resubmitted for Review'].includes(pet.review_status)} onClick={() => onEdit(pet)}><i className="bi bi-pencil me-1" />Edit</button></div>
      </div>
    </article></div>;
  })}</div>;
}

function PetSubmissionTimeline({ history }) {
  const fieldLabels = {
    name: 'Pet name', type: 'Pet type', breed: 'Breed', age_months: 'Age',
    gender: 'Gender', size: 'Size', color: 'Color', description: 'Description',
    health_info: 'Health condition', vaccination_status: 'Vaccination',
    neutered_status: 'Neutered / spayed', rehoming_reason: 'Rehoming reason',
  };
  const fileUrl = (attachment) => `${API_URL}?action=pet-submission-file&id=${encodeURIComponent(attachment.id)}`;
  const detailsFor = (event) => {
    if (!event.details) return {};
    if (typeof event.details === 'object') return event.details;
    try { return JSON.parse(event.details); } catch { return {}; }
  };
  return <ol className="submission-timeline">{history.map((event) => {
    const details = detailsFor(event);
    const previous = details.previous || {};
    const current = details.current || {};
    const changed = Object.keys(current).filter((key) => String(previous[key] ?? '') !== String(current[key] ?? ''));
    return <li key={event.id}>
      <span className="submission-timeline-dot" />
      <div className="submission-timeline-body">
        <div className="submission-timeline-heading"><strong>{event.from_status && event.from_status !== event.to_status ? `${event.from_status} → ${event.to_status}` : event.to_status}</strong><time>{new Date(String(event.created_at).replace(' ', 'T')).toLocaleString()}</time></div>
        {event.changed_by_name && <small>{event.changed_by_name}</small>}
        {event.public_note && <p>{event.public_note}</p>}
        {changed.length > 0 && <div className="submission-changes"><strong>Updated information</strong>{changed.map((key) => <span key={key}><b>{fieldLabels[key] || key}:</b> {previous[key] || 'Not provided'} <i className="bi bi-arrow-right mx-1" /> <b>{current[key] || 'Not provided'}</b></span>)}</div>}
        {event.attachments?.length > 0 && <div className="submission-attachments">{event.attachments.map((attachment) => attachment.attachment_type === 'photo'
          ? <a href={photoUrl(attachment.photo_path)} target="_blank" rel="noreferrer" key={attachment.id}><img src={photoUrl(attachment.photo_path)} alt={attachment.original_name} /><span>{attachment.original_name}</span></a>
          : <a className="submission-document-link" href={fileUrl(attachment)} target="_blank" rel="noreferrer" key={attachment.id}><i className="bi bi-file-earmark-text" />{attachment.original_name} · {(Number(attachment.size_bytes) / 1024).toFixed(0)} KB</a>)}</div>}
      </div>
    </li>;
  })}</ol>;
}

function OwnerPetModal({ pet = {}, branches, responseMode = false, busy, onClose, onSave }) {
  const editing = Boolean(pet.id);
  return <div className="modal-backdrop-custom"><div className="modal-dialog modal-dialog-centered modal-lg"><div className="modal-content modal-soft"><ValidatedForm onSubmit={onSave} encType="multipart/form-data">
    <div className="modal-header"><div><span className="eyebrow">{responseMode ? 'ADMIN REVIEW RESPONSE' : 'PET SUBMISSION'}</span><h2 className="modal-title fs-4">{responseMode ? `Respond about ${pet.name}` : editing ? `Update ${pet.name}` : 'Submit a pet for adoption'}</h2></div><button type="button" className="btn-close" onClick={onClose} aria-label="Close form" /></div>
    <div className="modal-body"><p className="text-muted small">{responseMode ? 'Update the requested details, explain your response, and attach photos or supporting documents.' : 'Submissions are private until an administrator approves them. Pet photos must be JPG, PNG, or WebP (up to 2 MB each; maximum 6).'}</p>
      {responseMode && <div className="submission-response-alert mb-3"><strong>Administrator requested</strong><span>{pet.review_note}</span></div>}
      <div className="row g-3">
        <div className="col-md-6"><label className="form-label" htmlFor="owner-pet-name">Pet name</label><ValidatedField label="Pet name" hideLabel><input id="owner-pet-name" className="form-control" name="name" defaultValue={pet.name || ''} minLength="2" maxLength="80" required /></ValidatedField></div>
        <div className="col-md-6"><label className="form-label" htmlFor="owner-pet-type">Pet type</label><ValidatedField label="Pet type" hideLabel><select id="owner-pet-type" className="form-select" name="type" defaultValue={pet.type || 'Dog'}>{['Dog','Cat','Bird','Rabbit','Other'].map((type) => <option key={type}>{type}</option>)}</select></ValidatedField></div>
        <div className="col-md-6"><label className="form-label" htmlFor="owner-pet-breed">Breed</label><ValidatedField label="Breed" hideLabel><input id="owner-pet-breed" className="form-control" name="breed" defaultValue={pet.breed || ''} maxLength="80" required placeholder="Enter a breed, Mixed Breed, or Unknown" /></ValidatedField></div>
        <div className="col-md-6"><label className="form-label" htmlFor="owner-pet-age">Age in months</label><ValidatedField label="Age in months" hideLabel><input id="owner-pet-age" className="form-control" name="age_months" type="number" min="0" max="240" defaultValue={pet.age_months ?? ''} required /></ValidatedField></div>
        {!editing && branches.length > 0 && <div className="col-md-6"><label className="form-label" htmlFor="owner-pet-branch">Preferred branch</label><ValidatedField label="Preferred branch" hideLabel><select id="owner-pet-branch" className="form-select" name="branch_id" defaultValue={pet.branch_id || branches[0].id} required>{branches.filter((branch) => branch.is_active !== false && branch.is_active !== 'f').map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></ValidatedField></div>}
        <div className="col-md-4"><label className="form-label" htmlFor="owner-pet-gender">Gender</label><ValidatedField label="Gender" hideLabel><select id="owner-pet-gender" className="form-select" name="gender" defaultValue={pet.gender || 'Unknown'} required><option>Male</option><option>Female</option><option>Unknown</option></select></ValidatedField></div>
        <div className="col-md-4"><label className="form-label" htmlFor="owner-pet-size">Size</label><ValidatedField label="Size" hideLabel><select id="owner-pet-size" className="form-select" name="size" defaultValue={pet.size || 'Small'}>{['Small','Medium','Large'].map((size) => <option key={size}>{size}</option>)}</select></ValidatedField></div>
        <div className="col-md-4"><label className="form-label" htmlFor="owner-pet-color">Color</label><ValidatedField label="Color" hideLabel><input id="owner-pet-color" className="form-control" name="color" defaultValue={pet.color || ''} maxLength="50" /></ValidatedField></div>
        <div className="col-md-6"><label className="form-label" htmlFor="owner-pet-vaccination">Vaccination status</label><ValidatedField label="Vaccination status" hideLabel><select id="owner-pet-vaccination" className="form-select" name="vaccination_status" defaultValue={pet.vaccination_status || 'Unknown'}>{['Yes','No','Unknown'].map((value) => <option key={value} value={value}>{value === 'Yes' ? 'Vaccinated' : value === 'No' ? 'Not vaccinated' : 'Unknown'}</option>)}</select></ValidatedField></div>
        <div className="col-md-6"><label className="form-label" htmlFor="owner-pet-neutered">Neutered / spayed</label><ValidatedField label="Neutered / spayed" hideLabel><select id="owner-pet-neutered" className="form-select" name="neutered_status" defaultValue={pet.neutered_status || 'Unknown'}>{['Yes','No','Unknown'].map((value) => <option key={value} value={value}>{value === 'Yes' ? 'Yes' : value === 'No' ? 'No' : 'Unknown'}</option>)}</select></ValidatedField></div>
        <div className="col-12"><label className="form-label" htmlFor="owner-pet-health">Health information</label><ValidatedField label="Health information" hideLabel><textarea id="owner-pet-health" className="form-control" name="health_info" rows="2" minLength="3" maxLength="2000" defaultValue={pet.health_info || ''} required placeholder="Describe known health information, or enter Unknown / Not yet assessed" /></ValidatedField></div>
        <div className="col-12"><label className="form-label" htmlFor="owner-pet-description">Pet description</label><ValidatedField label="Pet description" hideLabel><textarea id="owner-pet-description" className="form-control" name="description" rows="3" minLength="10" maxLength="3000" defaultValue={pet.description || ''} required /></ValidatedField></div>
        <div className="col-12"><label className="form-label" htmlFor="owner-pet-reason">Reason for rehoming</label><ValidatedField label="Reason for rehoming" hideLabel><textarea id="owner-pet-reason" className="form-control" name="rehoming_reason" rows="3" minLength="10" maxLength="2000" defaultValue={pet.rehoming_reason || ''} required /></ValidatedField></div>
        <div className="col-12"><label className="form-label" htmlFor="owner-pet-photos">Pet photos {editing ? '(optional; new photos are added to the submission history)' : '(required; select multiple)'}</label><ValidatedField label="Pet photos" hideLabel><input id="owner-pet-photos" className="form-control" type="file" name="photos[]" accept="image/jpeg,image/png,image/webp" multiple required={!editing} /></ValidatedField>{editing && pet.photos?.length > 0 && <small className="text-muted d-block mt-2">{pet.photos.length} photo(s) currently on file.</small>}</div>
        {responseMode && <>
          <div className="col-12"><label className="form-label" htmlFor="owner-pet-response">Your explanation or comments</label><ValidatedField label="Your explanation or comments" hideLabel><textarea id="owner-pet-response" className="form-control" name="response_message" rows="3" maxLength="3000" required placeholder="Explain what you have clarified or attached." /></ValidatedField></div>
          <div className="col-12"><label className="form-label" htmlFor="owner-pet-documents">Supporting documents (optional, up to 4 files; 2 MB each)</label><ValidatedField label="Supporting documents" hideLabel><input id="owner-pet-documents" className="form-control" type="file" name="supporting_documents[]" accept="image/jpeg,image/png,image/webp,application/pdf" multiple /></ValidatedField></div>
        </>}
      </div>
    </div>
    <div className="modal-footer"><button type="button" className="btn btn-light rounded-pill px-4" onClick={onClose}>Cancel</button><button className="btn btn-green rounded-pill px-4" type="submit" disabled={busy}>{busy ? 'Saving…' : responseMode ? 'Submit Response' : editing ? 'Save and resubmit' : 'Submit for review'}</button></div>
  </ValidatedForm></div></div></div>;
}

function PetSubmissionReviewPage({ pets, busy, canArchive, tab, onTabChange, onReview, onDelete, onDownloadPdf, pdfBusy }) {
  const [notes, setNotes] = useState({});
  const queuePets = pets.filter((pet) => ['Pending','Needs More Information','Resubmitted for Review'].includes(pet.review_status));
  const resolvedPets = pets.filter((pet) => ['Approved','Rejected'].includes(pet.review_status));
  const visiblePets = tab === 'reviewed' ? resolvedPets : queuePets;
  return <section className="container page-section">
    <div className="page-title"><div><span className="eyebrow">ADMIN REVIEW QUEUE</span><h1>Pet submissions</h1><p>Review submission details, owner responses, attached files, and the complete history.</p></div><span className="listing-count"><strong>{queuePets.length}</strong><span>awaiting<br />review</span></span></div>
    <div className="submission-review-tabs" role="tablist" aria-label="Pet submission status">
      <button type="button" className={tab === 'queue' ? 'active' : ''} onClick={() => onTabChange('queue')}>Pending review <span>{queuePets.length}</span></button>
      <button type="button" className={tab === 'reviewed' ? 'active' : ''} onClick={() => onTabChange('reviewed')}>Reviewed <span>{resolvedPets.length}</span></button>
    </div>
    {!visiblePets.length ? <EmptyState title={tab === 'reviewed' ? 'No reviewed submissions yet' : 'The review queue is clear'} text={tab === 'reviewed' ? 'Approved and rejected submissions will appear here.' : 'New submissions and owner responses will appear here for review.'} /> : <div className="row g-4">{visiblePets.map((pet) => <div className="col-12" key={pet.id}><article className="review-pet-card">
      <div className="review-pet-heading"><div><span className="eyebrow">{pet.type} · {pet.breed || 'Breed not specified'} · {ageLabel(pet.age_months)}</span><h2>{pet.name}</h2></div><div className="d-flex flex-wrap align-items-center gap-2"><StatusBadge status={pet.review_status} /><button type="button" className="btn btn-sm btn-outline-green rounded-pill" disabled={Boolean(pdfBusy)} onClick={() => onDownloadPdf(pet)}>{pdfBusy === `rehoming:${pet.id}` ? <><span className="spinner-border spinner-border-sm me-1" role="status" />Generating…</> : <><i className="bi bi-file-earmark-pdf me-1" />Download PDF</>}</button>{canArchive && <button type="button" className="btn btn-sm btn-outline-danger rounded-pill" onClick={() => onDelete(pet)}><i className="bi bi-archive me-1" />Archive</button>}</div></div>
      <div className="review-pet-photos">{(pet.photos?.length ? pet.photos : [pet.photo]).filter(Boolean).map((photo) => <img src={photoUrl(photo)} alt={`${pet.name} submitted photo`} key={photo} />)}</div>
      <div className="review-pet-info"><p><strong>Owner:</strong> {pet.owner_name} · {pet.owner_email} · {pet.owner_phone || 'No contact number'} · {pet.owner_address || 'No address'}</p><p><strong>Pet:</strong> {pet.gender} · {pet.size} · {pet.color || 'Color not specified'} · Vaccinated: {pet.vaccination_status} · Neutered/spayed: {pet.neutered_status}</p><p><strong>Health:</strong> {pet.health_info}</p><p><strong>Description:</strong> {pet.description}</p><p><strong>Reason for rehoming:</strong> {pet.rehoming_reason}</p></div>
      {pet.review_status === 'Needs More Information' && <div className="submission-response-alert"><strong><i className="bi bi-hourglass-split me-2" />Waiting for pet owner response</strong><span>{pet.review_note}</span></div>}
      {pet.review_status === 'Resubmitted for Review' && <div className="submission-resubmitted"><i className="bi bi-arrow-repeat me-2" /><strong>Resubmitted for review</strong> — the owner has provided an update.</div>}
      {pet.history?.length > 0 && <details className="submission-history-details" open={pet.review_status === 'Resubmitted for Review'}><summary>Full submission history ({pet.history.length})</summary><PetSubmissionTimeline history={pet.history} /></details>}
      {!['Needs More Information','Approved','Rejected'].includes(pet.review_status) && <>
        <label className="form-label" htmlFor={`review-note-${pet.id}`}>{pet.review_status === 'Resubmitted for Review' ? 'Review owner response' : 'Note to pet owner (required for requests or rejection)'}</label><textarea id={`review-note-${pet.id}`} className="form-control mb-3" rows="2" maxLength="2000" value={notes[pet.id] || ''} onChange={(event) => setNotes((current) => ({ ...current, [pet.id]: event.target.value }))} />
        <div className="d-flex flex-wrap justify-content-end gap-2"><button className="btn btn-outline-danger rounded-pill px-3" type="button" disabled={busy || !notes[pet.id]?.trim()} onClick={() => onReview(pet, 'Rejected', notes[pet.id] || '')}>Reject</button><button className="btn btn-outline-green rounded-pill px-3" type="button" disabled={busy || !notes[pet.id]?.trim()} onClick={() => onReview(pet, 'Needs More Information', notes[pet.id] || '')}>Request more information</button><button className="btn btn-green rounded-pill px-3" type="button" disabled={busy} onClick={() => onReview(pet, 'Approved', notes[pet.id] || '')}>Approve and publish</button></div>
      </>}
    </article></div>)}</div>}
  </section>;
}

function StatusBadge({ status }) {
  const classes = {
    Approved: 'badge-approved',
    Available: 'badge-available',
    Adopted: 'badge-adopted',
    Rejected: 'badge-rejected',
    'Information Requested': 'badge-information-requested',
    'Needs More Information': 'badge-information-requested',
    'Resubmitted for Review': 'badge-review',
    'Under Review': 'badge-review',
    'For Interview': 'badge-interview',
    Completed: 'badge-completed',
    Archived: 'badge-rejected',
    Restored: 'badge-approved',
    Scheduled: 'badge-scheduled',
    Cancelled: 'badge-cancelled',
    Pending: 'badge-pending',
  };
  return <span className={`status-badge ${classes[status] || 'badge-pending'}`}><span />{status}</span>;
}

function ApplicationDetailsModal({ detail, loading, role, busy, pdfBusy, error, onClearError, onDownloadPdf, onClose, onReview, onAddNote, onSaveInterview }) {
  const application = detail.application || {};
  const managed = ['staff','investigator','branch_admin','admin'].includes(role);
  const [status, setStatus] = useState(application.status || 'Pending');
  const [publicNote, setPublicNote] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [interviewId, setInterviewId] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [assessment, setAssessment] = useState('');
  const [interviewStatus, setInterviewStatus] = useState('Scheduled');
  const [actionErrors, setActionErrors] = useState({});
  const [noteError, setNoteError] = useState('');
  const [interviewError, setInterviewError] = useState('');

  useEffect(() => {
    setStatus(application.status || 'Pending');
    setPublicNote('');
  }, [application.id, application.status]);

  function chooseInterview(event) {
    const id = event.target.value;
    const interview = detail.interviews.find((item) => String(item.id) === id);
    setInterviewId(id);
    setScheduledAt(interview ? interview.scheduled_at.replace(' ', 'T').slice(0, 16) : '');
    setAssessment(interview?.assessment || '');
    setInterviewStatus(interview?.interview_status || 'Scheduled');
  }

  async function runAction(name, action, form) {
    setActionErrors((current) => ({ ...current, [name]: '' }));
    try {
      await action();
    } catch (error) {
      const details = getSubmitError(error, form);
      setActionErrors((current) => ({ ...current, [name]: details.message }));
    }
  }

  async function submitInterview(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!scheduledAt) {
      setInterviewError('Choose a date and time for the interview.');
      form.elements.namedItem('scheduled_at').focus();
      return;
    }
    setInterviewError('');
    await runAction('interview', () => onSaveInterview(application.id, interviewId, {
      scheduled_at: scheduledAt,
      assessment,
      interview_status: interviewStatus,
    }), form);
  }

  function documentLink(document) {
    return `${API_URL}?action=application-document&id=${encodeURIComponent(document.id)}`;
  }

  const answer = (value) => value === true || ['t','true','1'].includes(String(value).toLowerCase())
    ? 'Yes'
    : value === false || ['f','false','0'].includes(String(value).toLowerCase())
      ? 'No'
      : 'Not provided';
  const dateTime = (value) => value ? new Date(String(value).replace(' ', 'T')).toLocaleString() : 'Not provided';
  const statusOptions = application.status === 'Approved'
    ? ['Approved','Completed']
    : ['Rejected','Completed'].includes(application.status)
      ? [application.status]
      : ['Pending','Under Review','For Interview','Approved','Rejected'];

  return (
    <div className="modal-backdrop-custom application-detail-backdrop">
      <div className="modal-dialog modal-dialog-centered modal-xl application-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="application-detail-title">
        <div className="modal-content modal-soft application-detail-modal">
          <div className="modal-header">
            <div>
              <span className="eyebrow">{managed ? 'APPLICATION REVIEW' : 'YOUR ADOPTION JOURNEY'}</span>
              <h2 className="modal-title fs-4" id="application-detail-title">
                {loading ? 'Loading application...' : `${application.application_code || `APP-${String(application.id).padStart(6, '0')}`} · ${application.pet_name}`}
              </h2>
            </div>
            <button type="button" className="btn-close" onClick={onClose} aria-label="Close application details" />
          </div>
          {loading ? <div className="modal-body"><div className="text-center py-5"><span className="spinner-border text-green" role="status"><span className="visually-hidden">Loading...</span></span></div></div> : (
            <div className="modal-body application-detail-body">
              {error && <div className="alert alert-danger d-flex align-items-start justify-content-between gap-3" role="alert"><span>{error}</span><button type="button" className="btn-close" onClick={onClearError} aria-label="Dismiss error" /></div>}
              <div className="application-detail-status">
                <StatusBadge status={application.status} />
                <span>Submitted {dateTime(application.created_at)}</span>
                <span>Last updated {dateTime(application.updated_at || application.created_at)}</span>
              </div>
              <div className="application-detail-sections">
                <section className="application-detail-section">
                  <h3>Applicant information</h3>
                  <dl className="application-info-grid">
                    <dt>Full name</dt><dd>{application.applicant_full_name || application.adopter_name}</dd>
                    <dt>Age / gender</dt><dd>{application.applicant_age ? `${application.applicant_age} · ${application.applicant_gender || 'Not provided'}` : 'Not provided'}</dd>
                    <dt>Contact</dt><dd>{application.applicant_phone || application.adopter_phone || 'Not provided'}</dd>
                    <dt>Email</dt><dd>{application.applicant_email || application.adopter_email}</dd>
                    <dt>Address</dt><dd>{application.pet_owner_inquiry ? 'Shared privately with shelter administrators' : application.applicant_address || application.adopter_address || 'Not provided'}</dd>
                    <dt>Occupation</dt><dd>{application.occupation || 'Not provided'}</dd>
                  </dl>
                </section>
                <section className="application-detail-section">
                  <h3>Selected pet</h3>
                  <div className="application-pet-detail">
                    <img src={photoUrl(application.pet_photo) || fallbackPhoto} alt="" />
                    <div><strong>{application.pet_name}</strong><span>{application.pet_type || application.pet_type_snapshot} · {application.pet_breed || application.pet_breed_snapshot || 'Breed not specified'} · {ageLabel(application.pet_age_months ?? application.pet_age_months_snapshot ?? 0)}</span></div>
                  </div>
                  <h4>Reason for choosing this pet</h4><p className="application-long-answer">{application.reason_for_pet || application.reason}</p>
                  {application.reason_for_pet && <><h4>Why they want to adopt</h4><p className="application-long-answer">{application.reason}</p></>}
                </section>
                <section className="application-detail-section">
                  <h3>Home and care plan</h3>
                  <dl className="application-info-grid">
                    <dt>Residence</dt><dd>{application.housing_type}{application.home_ownership ? ` · ${application.home_ownership}` : ''}</dd>
                    <dt>Fenced yard</dt><dd>{answer(application.fenced_yard)}</dd>
                    <dt>Household</dt><dd>{application.household_members || 'Not provided'} members · agreement {answer(application.household_agrees)}</dd>
                    <dt>Other pets</dt><dd>{answer(application.has_other_pets)}{application.other_pets_details ? ` · ${application.other_pets_details}` : ''}</dd>
                    <dt>Previous pet owner</dt><dd>{answer(application.owned_pet_before)}</dd>
                    <dt>Currently has pets</dt><dd>{answer(application.currently_has_pets)}</dd>
                    <dt>Primary caregiver</dt><dd>{application.caregiver_name || 'Not provided'}</dd>
                    <dt>Hours alone</dt><dd>{application.hours_alone ?? 'Not provided'}</dd>
                    <dt>Can provide care</dt><dd>{answer(application.can_provide_care)}</dd>
                    <dt>Medical care commitment</dt><dd>{answer(application.willing_medical_care)}</dd>
                    <dt>Lifetime commitment</dt><dd>{answer(application.lifetime_commitment)}</dd>
                    <dt>Post-adoption monitoring</dt><dd>{answer(application.post_adoption_monitoring)}</dd>
                  </dl>
                </section>
                <section className="application-detail-section">
                  <h3>Required documents</h3>
                  {detail.documents.length ? <div className="application-document-list">{detail.documents.map((document) => (
                    <div className="application-document-item" key={document.id}>
                      {document.mime_type.startsWith('image/') && <a href={documentLink(document)} target="_blank" rel="noreferrer"><img src={documentLink(document)} alt={`Preview of ${document.original_name}`} /></a>}
                      <div><strong>{document.document_type.replaceAll('_', ' ')}</strong><span>{document.original_name} · {(Number(document.size_bytes) / 1024).toFixed(0)} KB</span></div>
                      <a className="btn btn-sm btn-outline-green rounded-pill" href={documentLink(document)} target="_blank" rel="noreferrer">Preview</a>
                      <a className="btn btn-sm btn-light rounded-pill" href={`${documentLink(document)}&download=1`}>Download</a>
                    </div>
                  ))}</div> : <p className="text-muted mb-0">{application.pet_owner_inquiry ? 'Identity documents are kept private and reviewed by authorized shelter staff.' : 'No documents are attached.'}</p>}
                </section>
                <section className="application-detail-section">
                  <h3>Application timeline</h3>
                  {detail.history.length ? <ol className="application-timeline">{detail.history.map((item) => (
                    <li key={item.id}>
                      <span className="application-timeline-dot" />
                      <div><strong>{item.from_status && item.from_status !== item.to_status ? `${item.from_status} → ${item.to_status}` : item.to_status}</strong><time>{dateTime(item.created_at)}</time>{item.public_note && <p>{item.public_note}</p>}{managed && item.internal_note && <p className="application-internal-note"><strong>Internal note:</strong> {item.internal_note}</p>}<small>{item.changed_by || 'System'}</small></div>
                    </li>
                  ))}</ol> : <EmptyState title="No history yet" text="Application updates will appear here." compact />}
                </section>
                <section className="application-detail-section">
                  <h3>Interviews</h3>
                  {detail.interviews.length ? <div className="application-interview-list">{detail.interviews.map((interview) => <div key={interview.id}><strong>{dateTime(interview.scheduled_at)}</strong><StatusBadge status={interview.interview_status} />{managed && interview.assessment && <p>{interview.assessment}</p>}</div>)}</div> : <p className="text-muted mb-0">No interviews have been scheduled.</p>}
                </section>
              </div>
              {managed && (
                <div className="application-admin-tools">
                  <section className="application-detail-section">
                    <h3>Update application status</h3>
                    <form className="row g-3" onSubmit={(event) => { event.preventDefault(); runAction('status', () => onReview(application.id, status, publicNote), event.currentTarget); }}>
                      <div className="col-md-5"><label className="form-label" htmlFor="application-next-status">Status</label><select id="application-next-status" className="form-select" value={status} onChange={(event) => setStatus(event.target.value)}>{statusOptions.map((value) => <option key={value}>{value}</option>)}</select></div>
                      <div className="col-12"><label className="form-label" htmlFor="application-public-note">Update for applicant (optional)</label><textarea id="application-public-note" className="form-control" rows="2" maxLength="3000" value={publicNote} onChange={(event) => setPublicNote(event.target.value)} /></div>
                      {actionErrors.status && <div className="col-12"><div className="alert alert-danger py-2 mb-0" role="alert">{actionErrors.status}</div></div>}
                      <div className="col-12 text-end"><button className="btn btn-green rounded-pill px-4" type="submit" disabled={busy}>Save status</button></div>
                    </form>
                  </section>
                  <section className="application-detail-section">
                    <h3>Internal note</h3>
                    <form noValidate onSubmit={async (event) => {
                      event.preventDefault();
                      if (!internalNote.trim()) {
                        setNoteError('Enter an internal note before saving.');
                        return;
                      }
                      setNoteError('');
                      await runAction('note', async () => {
                        await onAddNote(application.id, internalNote);
                        setInternalNote('');
                      }, event.currentTarget);
                    }}>
                      <label className="form-label" htmlFor="application-internal-note">Visible to staff only</label>
                      <textarea id="application-internal-note" name="note" className={`form-control mb-2${noteError ? ' is-invalid' : ''}`} aria-invalid={noteError ? 'true' : undefined} rows="2" maxLength="3000" value={internalNote} onChange={(event) => { setInternalNote(event.target.value); setNoteError(''); }} />
                      {(noteError || actionErrors.note) && <div className="invalid-feedback d-block mb-2" role="alert">{noteError || actionErrors.note}</div>}
                      <button className="btn btn-outline-green rounded-pill px-4" type="submit" disabled={busy}>Add internal note</button>
                    </form>
                  </section>
                  <section className="application-detail-section">
                    <h3>Schedule or assess an interview</h3>
                    <form className="row g-3" noValidate onSubmit={submitInterview}>
                      <div className="col-12"><label className="form-label" htmlFor="application-interview-select">Interview record</label><select id="application-interview-select" className="form-select" value={interviewId} onChange={chooseInterview}><option value="">Create new interview</option>{detail.interviews.map((interview) => <option key={interview.id} value={interview.id}>{dateTime(interview.scheduled_at)}</option>)}</select></div>
                      <div className="col-md-6"><label className="form-label" htmlFor="application-interview-date">Date and time</label><input id="application-interview-date" name="scheduled_at" className={`form-control${interviewError ? ' is-invalid' : ''}`} aria-invalid={interviewError ? 'true' : undefined} type="datetime-local" value={scheduledAt} onChange={(event) => { setScheduledAt(event.target.value); setInterviewError(''); }} />{(interviewError || actionErrors.interview) && <div className="invalid-feedback d-block" role="alert">{interviewError || actionErrors.interview}</div>}</div>
                      <div className="col-md-6"><label className="form-label" htmlFor="application-interview-status">Interview status</label><select id="application-interview-status" className="form-select" value={interviewStatus} onChange={(event) => setInterviewStatus(event.target.value)}>{['Scheduled','Completed','Cancelled'].map((value) => <option key={value}>{value}</option>)}</select></div>
                      <div className="col-12"><label className="form-label" htmlFor="application-interview-assessment">Assessment result</label><textarea id="application-interview-assessment" className="form-control" rows="3" maxLength="3000" value={assessment} onChange={(event) => setAssessment(event.target.value)} /></div>
                      <div className="col-12 text-end"><button className="btn btn-outline-green rounded-pill px-4" type="submit" disabled={busy}>Save interview</button></div>
                    </form>
                  </section>
                </div>
              )}
            </div>
          )}
          <div className="modal-footer">{['admin','branch_admin'].includes(role) && !loading && <button type="button" className="btn btn-outline-green rounded-pill px-4" disabled={Boolean(pdfBusy)} onClick={() => onDownloadPdf(application.id)}>{pdfBusy === `application:${application.id}` ? <><span className="spinner-border spinner-border-sm me-2" role="status" />Generating PDF…</> : <><i className="bi bi-file-earmark-pdf me-2" />Download PDF</>}</button>}<button className="btn btn-light rounded-pill px-4" type="button" onClick={onClose}>Close</button></div>
        </div>
      </div>
    </div>
  );
}

function ManagePets({ pets, canArchive, onAdd, onEdit, onDelete, onHealth }) {
  return <section className="container page-section"><div className="page-title"><div><span className="eyebrow">SHELTER CATALOG</span><h1>Manage pet profiles</h1><p>Keep profiles, availability, and health records up to date.</p></div><button className="btn btn-green rounded-pill px-4" onClick={onAdd}><i className="bi bi-plus-lg me-2" />Add a pet</button></div><div className="table-card"><div className="table-responsive"><table className="table align-middle mb-0"><thead><tr><th>Pet</th><th>Age</th><th>Status</th><th>Actions</th></tr></thead><tbody>{pets.map((pet) => <tr key={pet.id}><td><div className="table-pet"><img src={photoUrl(pet.photo) || fallbackPhoto} alt="" /><span><strong>{pet.name}</strong><small>{pet.breed || pet.type} · {pet.gender}</small></span></div></td><td>{ageLabel(pet.age_months)}</td><td><span className="status-text">{pet.status}</span></td><td><div className="d-flex gap-2 flex-wrap"><button className="btn btn-sm btn-light" onClick={() => onEdit(pet)}><i className="bi bi-pencil me-1" />Edit</button><button className="btn btn-sm btn-light" onClick={() => onHealth(pet)}><i className="bi bi-clipboard2-pulse me-1" />Health</button>{canArchive && <button className="btn btn-sm btn-outline-danger" aria-label={`Archive ${pet.name}`} title="Move to Deleted records" onClick={() => onDelete(pet)}><i className="bi bi-archive" /></button>}</div></td></tr>)}{!pets.length && <tr><td colSpan="4"><EmptyState title="No pet profiles yet" text="Add a profile to make a pet visible to adopters." compact /></td></tr>}</tbody></table></div></div></section>;
}

function DeletedPetsPage({ pets, audit, restoreBusyId, onRestore }) {
  const reasonLabels = {
    duplicate: 'Duplicate record',
    inappropriate: 'Inappropriate or inaccurate content',
    policy_violation: 'Policy violation',
    owner_request: "Pet owner's request",
    other: 'Other',
  };
  return <section className="container page-section">
    <div className="page-title"><div><span className="eyebrow">ADMIN RECORDS</span><h1>Deleted records</h1><p>Archived pet listings and rehoming submissions are hidden from active views; their applications, photos, and history remain intact.</p></div><span className="listing-count"><strong>{pets.length}</strong><span>archived<br />records</span></span></div>
    {!pets.length ? <EmptyState title="No archived pet records" text="Records archived by administrators will be available here for restoration." /> : <div className="table-card"><div className="table-responsive"><table className="table align-middle mb-0">
      <thead><tr><th>Pet</th><th>Owner</th><th>Previous status</th><th>Reason</th><th>Archived</th><th>Action</th></tr></thead>
      <tbody>{pets.map((pet) => <tr key={pet.id}>
        <td><div className="table-pet"><img src={photoUrl(pet.photo) || fallbackPhoto} alt="" /><span><strong>{pet.name}</strong><small>{pet.breed || pet.type} · {pet.gender}</small></span></div></td>
        <td>{pet.owner_name || 'Shelter listing'}</td>
        <td><div>{pet.status}<small className="d-block text-muted">{pet.review_status}</small></div></td>
        <td><strong>{reasonLabels[pet.deletion_reason] || 'Other'}</strong>{pet.deletion_reason_details && <small className="d-block text-muted">{pet.deletion_reason_details}</small>}</td>
        <td><div>{new Date(pet.deleted_at).toLocaleString()}<small className="d-block text-muted">{pet.deleted_by_name || 'Administrator'}</small></div></td>
        <td><button className="btn btn-sm btn-outline-green rounded-pill" type="button" disabled={restoreBusyId === pet.id} onClick={() => onRestore(pet)}>{restoreBusyId === pet.id ? <><span className="spinner-border spinner-border-sm me-1" role="status" />Restoring…</> : <><i className="bi bi-arrow-counterclockwise me-1" />Restore</>}</button></td>
      </tr>)}</tbody>
    </table></div></div>}
    <section className="mt-4">
      <h2 className="subsection-title">Recent archive activity</h2>
      <p className="text-muted small">The latest 100 archive and restore actions. The complete audit trail is retained in the database.</p>
      {!audit.length ? <EmptyState title="No archive activity" text="Deletion and restoration actions will be recorded here." compact /> : <div className="table-card"><div className="table-responsive"><table className="table align-middle mb-0">
        <thead><tr><th>Action</th><th>Pet</th><th>Reason</th><th>Previous status</th><th>Administrator</th><th>Date</th></tr></thead>
        <tbody>{audit.map((entry) => <tr key={entry.id}>
          <td><StatusBadge status={entry.action === 'deleted' ? 'Archived' : 'Restored'} /></td>
          <td>{entry.pet_name} <small className="text-muted">#{entry.pet_id}</small></td>
          <td>{entry.reason ? reasonLabels[entry.reason] || entry.reason : '—'}{entry.explanation && <small className="d-block text-muted">{entry.explanation}</small>}</td>
          <td>{entry.pet_status} · {entry.review_status}</td>
          <td>{entry.actor_name || 'Administrator'}</td>
          <td>{new Date(entry.created_at).toLocaleString()}</td>
        </tr>)}</tbody>
      </table></div></div>}
    </section>
  </section>;
}

function DeletePetModal({ pet, busy, onCancel, onConfirm }) {
  const [reason, setReason] = useState('');
  const [explanation, setExplanation] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!reason) {
      setFieldErrors({ reason: 'Choose a reason for archiving this record.' });
      form.elements.namedItem('reason').focus();
      return;
    }
    if (reason === 'other' && !explanation.trim()) {
      setFieldErrors({ explanation: 'Add an explanation when selecting Other.' });
      form.elements.namedItem('explanation').focus();
      return;
    }
    setFieldErrors({});
    setFormError('');
    try {
      await onConfirm(reason, explanation.trim());
    } catch (error) {
      const details = getSubmitError(error, form);
      if (details.field) {
        setFieldErrors({ [details.field]: details.message });
        form.elements.namedItem(details.field)?.focus();
      } else {
        setFormError(details.message);
      }
    }
  }
  return <div className="modal-backdrop-custom">
    <div className="modal-dialog modal-dialog-centered modal-lg" role="dialog" aria-modal="true" aria-labelledby="archive-pet-title">
      <form className="modal-content modal-soft" noValidate onSubmit={submit} onChange={(event) => {
        const name = event.target.name;
        if (name && fieldErrors[name]) setFieldErrors((current) => ({ ...current, [name]: '' }));
        setFormError('');
      }}>
        <div className="modal-header"><div><span className="eyebrow">ADMIN ACTION</span><h2 className="modal-title fs-4" id="archive-pet-title">Move {pet.name} to Deleted records?</h2></div><button type="button" className="btn-close" onClick={onCancel} disabled={busy} aria-label="Cancel archive" /></div>
        <div className="modal-body">
          {formError && <div className="alert alert-danger form-submit-error" role="alert">{formError}</div>}
          <p className="text-muted">This hides the record from public listings and active management. Applications, photos, and review history are preserved, and an administrator can restore it later.</p>
          <label className="form-label" htmlFor="archive-reason">Reason for archiving</label>
          <select className={`form-select${fieldErrors.reason ? ' is-invalid' : ''}`} id="archive-reason" name="reason" value={reason} onChange={(event) => setReason(event.target.value)} aria-invalid={fieldErrors.reason ? 'true' : undefined}>
            <option value="">Choose a reason</option>
            <option value="duplicate">Duplicate record</option>
            <option value="inappropriate">Inappropriate or inaccurate content</option>
            <option value="policy_violation">Policy violation</option>
            <option value="owner_request">Pet owner's request</option>
            <option value="other">Other</option>
          </select>
          {fieldErrors.reason && <div className="invalid-feedback d-block" role="alert">{fieldErrors.reason}</div>}
          <label className="form-label" htmlFor="archive-explanation">Additional explanation{reason === 'other' ? ' (required)' : ' (optional)'}</label>
          <textarea className={`form-control${fieldErrors.explanation ? ' is-invalid' : ''}`} id="archive-explanation" name="explanation" rows="3" maxLength="1000" aria-invalid={fieldErrors.explanation ? 'true' : undefined} value={explanation} onChange={(event) => setExplanation(event.target.value)} placeholder="Add context for the audit record" />
          {fieldErrors.explanation && <div className="invalid-feedback d-block" role="alert">{fieldErrors.explanation}</div>}
          <small className="text-muted">{explanation.length}/1000 characters</small>
        </div>
        <div className="modal-footer"><button type="button" className="btn btn-light rounded-pill px-4" onClick={onCancel} disabled={busy}>Cancel</button><button type="submit" className="btn btn-danger rounded-pill px-4" disabled={busy}>{busy ? <><span className="spinner-border spinner-border-sm me-2" role="status" />Archiving…</> : <><i className="bi bi-archive me-2" />Confirm archive</>}</button></div>
      </form>
    </div>
  </div>;
}

function PetModal({ pet, branches, canAssignBranch, onClose, onSave }) {
  const editing = Boolean(pet.id);
  const [photoPreview, setPhotoPreview] = useState(pet.photo ? photoUrl(pet.photo) : '');
  const [photoError, setPhotoError] = useState('');
  useEffect(() => () => {
    if (photoPreview.startsWith('blob:')) URL.revokeObjectURL(photoPreview);
  }, [photoPreview]);
  function handlePhotoChange(event) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    const validType = ['image/jpeg','image/png','image/webp'].includes(file.type);
    const message = !validType ? 'Choose a JPEG, PNG, or WebP image.'
      : file.size > 2 * 1024 * 1024 ? 'Choose an image no larger than 2 MB.' : '';
    event.currentTarget.setCustomValidity(message);
    setPhotoError(message);
    if (message) return;
    setPhotoPreview(URL.createObjectURL(file));
  }
  return <div className="modal-backdrop-custom"><div className="modal-dialog modal-dialog-centered modal-lg"><div className="modal-content modal-soft"><ValidatedForm onSubmit={onSave} encType="multipart/form-data"><div className="modal-header"><div><span className="eyebrow">PET PROFILE</span><h2 className="modal-title fs-4">{editing ? `Edit ${pet.name}` : 'Add a pet'}</h2></div><button type="button" className="btn-close" onClick={onClose} /></div><div className="modal-body"><div className="row g-3">
    <div className="col-md-6"><ValidatedField label="Name"><input className="form-control" name="name" defaultValue={pet.name || ''} minLength="2" maxLength="80" required /></ValidatedField></div>
    <div className="col-md-6"><ValidatedField label="Species"><select className="form-select" name="type" defaultValue={pet.type || 'Dog'} required>{['Dog','Cat','Rabbit','Bird','Other'].map((x) => <option key={x}>{x}</option>)}</select></ValidatedField></div>
    <div className="col-md-6"><ValidatedField label="Breed (or Mixed Breed / Unknown)"><input className="form-control" name="breed" defaultValue={pet.breed || ''} maxLength="80" required /></ValidatedField></div>
    <div className="col-md-6"><ValidatedField label="Age in months"><input className="form-control" type="number" min="0" max="240" name="age_months" defaultValue={pet.age_months ?? ''} required /></ValidatedField></div>
    <div className="col-md-4"><ValidatedField label="Sex"><select className="form-select" name="gender" defaultValue={pet.gender || 'Unknown'} required>{['Male','Female','Unknown'].map((x) => <option key={x}>{x}</option>)}</select></ValidatedField></div>
    <div className="col-md-4"><ValidatedField label="Size"><select className="form-select" name="size" defaultValue={pet.size || 'Medium'} required>{['Small','Medium','Large'].map((x) => <option key={x}>{x}</option>)}</select></ValidatedField></div>
    <div className="col-md-4"><ValidatedField label="Adoption status"><select className="form-select" name="status" defaultValue={pet.status || 'Available'} required>{['Available','Pending Adoption','Adopted','Unavailable'].map((x) => <option key={x}>{x}</option>)}</select></ValidatedField></div>
    {canAssignBranch && <div className="col-md-6"><ValidatedField label="Branch assignment"><select className="form-select" name="branch_id" defaultValue={pet.branch_id || ''} required><option value="">Choose an active branch</option>{branches.filter((branch) => branch.is_active !== false && branch.is_active !== 'f').map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></ValidatedField></div>}
    <div className="col-md-6"><ValidatedField label="Color (optional)"><input className="form-control" name="color" defaultValue={pet.color || ''} maxLength="50" /></ValidatedField></div>
    <div className="col-md-6"><ValidatedField label={`Pet image${editing ? ' (optional to replace)' : ''} · JPEG, PNG, WebP · max 2 MB`} externalError={photoError}><input className="form-control" type="file" name="photo" accept="image/jpeg,image/png,image/webp" required={!editing && !pet.photo} onChange={(event) => {
      handlePhotoChange(event);
      if (!event.currentTarget.files?.length) {
        event.currentTarget.setCustomValidity('');
        setPhotoError('');
      }
    }} /></ValidatedField>{photoPreview && <img className="pet-form-preview mt-2" src={photoPreview} alt="Selected pet image preview" />}</div>
    <div className="col-12"><ValidatedField label="Description"><textarea className="form-control" name="description" rows="3" minLength="10" maxLength="3000" defaultValue={pet.description || ''} required /></ValidatedField></div>
    <div className="col-12"><ValidatedField label="Health information (enter Unknown / Not yet assessed if needed)"><textarea className="form-control" name="health_info" rows="2" minLength="3" maxLength="2000" defaultValue={pet.health_info || ''} required /></ValidatedField></div>
  </div></div><div className="modal-footer"><button type="button" className="btn btn-light rounded-pill px-4" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-green rounded-pill px-4">{editing ? 'Save changes' : 'Create profile'}</button></div></ValidatedForm></div></div></div>;
}

function HealthModal({ pet, records, form, setForm, onClose, onSubmit, onDelete }) {
  const change = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return <div className="modal-backdrop-custom"><div className="modal-dialog modal-dialog-centered modal-lg"><div className="modal-content modal-soft"><div className="modal-header"><div><span className="eyebrow">CARE & WELLNESS</span><h2 className="modal-title fs-4">{pet.name}'s health records</h2></div><button type="button" className="btn-close" onClick={onClose} /></div><div className="modal-body"><ValidatedForm onSubmit={onSubmit} className="health-form row g-3">
    <div className="col-md-4"><ValidatedField label="Record type"><select className="form-select" name="record_type" value={form.record_type} onChange={(e) => change('record_type', e.target.value)}>{['Vaccination','Medical','Checkup','Treatment'].map((x) => <option key={x}>{x}</option>)}</select></ValidatedField></div>
    <div className="col-md-8"><ValidatedField label="Title"><input className="form-control" name="title" value={form.title} onChange={(e) => change('title', e.target.value)} required maxLength="120" placeholder="e.g. Rabies vaccination" /></ValidatedField></div>
    <div className="col-md-4"><ValidatedField label="Record date"><input className="form-control" name="record_date" type="date" value={form.record_date} onChange={(e) => change('record_date', e.target.value)} required /></ValidatedField></div>
    <div className="col-md-4"><ValidatedField label="Next due date"><input className="form-control" name="next_due_date" type="date" value={form.next_due_date} onChange={(e) => change('next_due_date', e.target.value)} /></ValidatedField></div>
    <div className="col-md-4"><ValidatedField label="Veterinarian"><input className="form-control" name="veterinarian" value={form.veterinarian} onChange={(e) => change('veterinarian', e.target.value)} maxLength="120" /></ValidatedField></div>
    <div className="col-12"><ValidatedField label="Notes"><textarea className="form-control" name="notes" value={form.notes} onChange={(e) => change('notes', e.target.value)} rows="2" /></ValidatedField></div>
    <div className="col-12 text-end"><button className="btn btn-green rounded-pill px-4" type="submit">Add health record</button></div>
  </ValidatedForm><hr /><div className="health-record-list">{records.map((record) => <div className="health-record-item" key={record.id}><div><span className="record-type">{record.record_type}</span><strong>{record.title}</strong><small>{record.record_date}{record.next_due_date ? ` · Next due ${record.next_due_date}` : ''}{record.veterinarian ? ` · ${record.veterinarian}` : ''}</small>{record.notes && <p>{record.notes}</p>}</div><button className="btn btn-sm btn-outline-danger" onClick={() => onDelete(record.id)} aria-label="Delete health record"><i className="bi bi-trash" /></button></div>)}{!records.length && <p className="text-muted mb-0">No health records have been added.</p>}</div></div><div className="modal-footer"><button className="btn btn-light rounded-pill px-4" onClick={onClose}>Done</button></div></div></div></div>;
}

function ProfilePage({ profile, onSave, onPassword, onRequestEmailChange, busy, pendingEmail, onResumeEmailChange }) {
  return <section className="container page-section">
    <div className="page-title"><div><span className="eyebrow">YOUR ACCOUNT</span><h1>Profile settings</h1><p>Keep your account details up to date.</p></div></div>
    <div className="row g-4">
      <div className="col-lg-7">
        <div className="form-card">
          <h2>Personal information</h2>
          <ValidatedForm onSubmit={onSave}>
            <ValidatedField label="Full name"><input className="form-control mb-3" name="full_name" defaultValue={profile.full_name} required maxLength="120" /></ValidatedField>
            <ValidatedField label="Email"><input className="form-control mb-3" type="email" name="email" defaultValue={profile.email} readOnly aria-describedby="profile-email-help" /></ValidatedField>
            <small id="profile-email-help" className="form-text d-block mb-3">To change your email, verify the new address below.</small>
            <PhoneFields phone={profile.phone || ''} label="Phone (optional)" />
            <ValidatedField label="Address (optional)"><textarea className="form-control mb-4" name="address" defaultValue={profile.address || ''} rows="2" /></ValidatedField>
            <button className="btn btn-green rounded-pill px-4">Save profile</button>
          </ValidatedForm>
        </div>
      </div>
      <div className="col-lg-5">
        <div className="form-card">
          <h2>Change email address</h2>
          <p className="text-muted">We'll send a verification code to your new address. Your current email stays active until verification succeeds.</p>
          {pendingEmail && <div className="alert alert-info" role="status">
            Verification is pending for <strong>{pendingEmail}</strong>.
            <button type="button" className="btn btn-link p-0 ms-2" onClick={onResumeEmailChange}>Continue verification</button>
          </div>}
          <ValidatedForm onSubmit={onRequestEmailChange}>
            <ValidatedField label="New email address"><input className="form-control mb-3" type="email" name="new_email" required maxLength="150" autoComplete="email" /></ValidatedField>
            <button className="btn btn-outline-green rounded-pill px-4" disabled={busy}>
              {busy ? 'Sending code…' : 'Send verification code'}
            </button>
          </ValidatedForm>
        </div>
        <div className="form-card mt-3">
          <h2>Change password</h2><p className="text-muted">Choose a password with at least 8 characters.</p>
          <ValidatedForm onSubmit={onPassword}>
            <ValidatedField label="Current password"><input className="form-control mb-3" name="current_password" type="password" required /></ValidatedField>
            <ValidatedField label="New password"><input className="form-control mb-4" name="new_password" type="password" minLength="8" maxLength="200" required /></ValidatedField>
            <button className="btn btn-outline-green rounded-pill px-4">Update password</button>
          </ValidatedForm>
        </div>
        <div className="role-card mt-3"><i className="bi bi-shield-check" /><span><strong>Account role</strong><small>{roleDisplayLabel(profile.role)}</small></span></div>
      </div>
    </div>
  </section>;
}

function roleDisplayLabel(role) {
  return ({
    adopter: 'Regular User',
    staff: 'Staff',
    investigator: 'Investigator',
    branch_admin: 'Branch Admin',
    admin: 'Super Admin',
  })[role] || role || 'Unknown';
}

function UsersPage({ users, branches, role, onUpdate }) {
  const isSuperAdmin = role === 'admin';
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const visibleUsers = users.filter((account) => {
    const query = search.trim().toLowerCase();
    const matchesSearch = !query ||
      [account.full_name, account.email, account.role, account.branch_name]
        .some((value) => String(value || '').toLowerCase().includes(query));
    return matchesSearch && (!roleFilter || account.role === roleFilter);
  });
  return <section className="container page-section">
    <div className="page-title"><div><span className="eyebrow">{isSuperAdmin ? 'SYSTEM ADMINISTRATION' : 'BRANCH WORKSPACE'}</span><h1>{isSuperAdmin ? 'Account management' : 'Branch staff'}</h1><p>{isSuperAdmin ? 'Assign staff, investigators, and branch administrators while controlling account access.' : 'Manage staff and investigators assigned to your branch.'}</p></div></div>
    <div className="row g-2 mb-3">
      <div className="col-md-8"><input className="form-control" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email, role, or branch" aria-label="Search accounts" /></div>
      <div className="col-md-4"><select className="form-select" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} aria-label="Filter by role">
        <option value="">All roles</option>
        {(isSuperAdmin ? ['adopter','staff','investigator','branch_admin','admin'] : ['staff','investigator']).map((item) => <option key={item} value={item}>{roleDisplayLabel(item)}</option>)}
      </select></div>
    </div>
    <div className="table-card"><div className="table-responsive"><table className="table align-middle mb-0">
      <thead><tr><th>Account</th><th>Role</th><th>Branch assignment</th><th>Created</th><th>Access</th></tr></thead>
      <tbody>{visibleUsers.map((account) => <tr key={account.id}>
        <td><strong>{account.full_name}</strong><small className="d-block text-muted">{account.email}{account.phone ? ` · ${account.phone}` : ''}</small></td>
        <td>{isSuperAdmin ? <select className="form-select form-select-sm role-select" value={account.role} onChange={(event) => {
          const nextRole = event.target.value;
          const firstActiveBranch = branches.find((branch) => branch.is_active !== false && branch.is_active !== 'f')?.id;
          onUpdate(account, {
            role: nextRole,
            branch_id: ['staff','investigator','branch_admin'].includes(nextRole)
              ? account.branch_id || firstActiveBranch || ''
              : null,
            is_active: account.is_active,
          });
        }}>{['adopter','staff','investigator','branch_admin','admin'].map((value) => <option key={value} value={value}>{roleDisplayLabel(value)}</option>)}</select> : <span>{roleDisplayLabel(account.role)}</span>}</td>
        {isSuperAdmin ? <td><select className="form-select form-select-sm" aria-label={`Branch for ${account.full_name}`} value={account.branch_id || ''} onChange={(event) => onUpdate(account, {
          role: account.role,
          branch_id: event.target.value || null,
          is_active: account.is_active,
        })}><option value="">No branch</option>{branches.filter((branch) => branch.is_active !== false && branch.is_active !== 'f' || Number(branch.id) === Number(account.branch_id)).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}{branch.is_active === false || branch.is_active === 'f' ? ' (Inactive)' : ''}</option>)}</select></td> : <td>{account.branch_name || 'Not assigned'}</td>}
        <td>{new Date(account.created_at).toLocaleDateString()}</td>
        <td><button className={`btn btn-sm rounded-pill ${account.is_active ? 'btn-outline-danger' : 'btn-outline-success'}`} onClick={() => onUpdate(account, { role: account.role, branch_id: account.branch_id || null, is_active: !account.is_active })}>{account.is_active ? 'Deactivate' : 'Activate'}</button></td>
      </tr>)}{!visibleUsers.length && <tr><td colSpan={5}><EmptyState title={users.length ? 'No matching accounts' : isSuperAdmin ? 'No accounts found' : 'No branch staff assigned'} text={users.length ? 'Try another search or role filter.' : isSuperAdmin ? 'Registered accounts will be listed here.' : 'Assign staff or investigators to this branch from the system account management page.'} compact /></td></tr>}</tbody>
    </table></div></div>
  </section>;
}

function hasValidBranchLocation(location) {
  const latitude = Number(location?.latitude);
  const longitude = Number(location?.longitude);
  return location?.latitude !== '' && location?.latitude !== null && location?.latitude !== undefined &&
    location?.longitude !== '' && location?.longitude !== null && location?.longitude !== undefined &&
    Number.isFinite(latitude) && Number.isFinite(longitude) &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180 &&
    Boolean(location?.map_address?.trim());
}

function BranchesPage({ branches, busy, onSave, onUpdate, onGetDirections }) {
  const [editing, setEditing] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [locationAttempted, setLocationAttempted] = useState(false);
  function startEdit(branch = null) {
    setLocationAttempted(false);
    setEditing({
      ...(branch || {}),
      address: branch?.address || '',
      latitude: branch?.latitude ?? '',
      longitude: branch?.longitude ?? '',
      map_address: branch?.map_address || '',
      place_id: branch?.place_id || '',
    });
    setFormKey((key) => key + 1);
  }
  return <section className="container page-section">
    <div className="page-title"><div><span className="eyebrow">SYSTEM ADMINISTRATION</span><h1>Branch management</h1><p>Manage shelter locations, branch access, and local workload from one shared system.</p></div><button className="btn btn-green rounded-pill px-4" type="button" onClick={() => startEdit()}><i className="bi bi-plus-lg me-2" />Add branch</button></div>
    {editing !== false && <div className="form-card mb-4">
      <div className="d-flex justify-content-between align-items-start gap-3"><div><h2>{editing?.id ? `Edit ${editing.name}` : 'Register a branch'}</h2><p className="text-muted">Branch IDs are generated automatically. Assign administrators and staff in Account management.</p></div><button className="btn-close" type="button" aria-label="Close branch form" onClick={() => setEditing(false)} /></div>
      <ValidatedForm key={`${editing?.id || 'new'}-${formKey}`} onSubmit={async (event) => {
        setLocationAttempted(true);
        if (!hasValidBranchLocation(editing)) return;
        const saved = await onSave(event, editing);
        if (saved) setEditing(false);
      }}>
        <div className="row g-3">
          <div className="col-md-6"><ValidatedField label="Branch name"><input className="form-control" name="name" defaultValue={editing?.name || ''} required minLength="2" maxLength="120" /></ValidatedField></div>
          <div className="col-md-6"><ValidatedField label="Email address"><input className="form-control" name="email" type="email" defaultValue={editing?.email || ''} required maxLength="150" /></ValidatedField></div>
          <div className="col-md-8"><ValidatedField label="Branch address"><textarea className="form-control" name="address" value={editing?.address || ''} onChange={(event) => setEditing((current) => ({ ...current, address: event.target.value }))} rows="2" required maxLength="500" /></ValidatedField></div>
          <div className="col-md-4"><ValidatedField label="Contact number"><input className="form-control" name="phone" type="tel" defaultValue={editing?.phone || ''} required minLength="7" maxLength="30" pattern="[+0-9() .-]{7,30}" /></ValidatedField></div>
          {editing?.id && <div className="col-md-4"><ValidatedField label="Branch status"><select className="form-select" name="is_active" defaultValue={String(editing.is_active)}><option value="true">Active</option><option value="false">Inactive</option></select></ValidatedField></div>}
          <div className="col-12">
            <label className="form-label">Branch location <span className="text-danger">*</span></label>
            <Suspense fallback={<div className="branch-map-loading" role="status">Loading location picker…</div>}>
              <BranchLocationPicker value={editing} onChange={(location) => setEditing((current) => ({ ...current, ...location }))} />
            </Suspense>
            <div className="mt-3"><ValidatedField label="Selected map address" externalError={locationAttempted && !hasValidBranchLocation(editing) ? 'Choose a location on the map or search for an address before saving.' : ''}><input className="form-control" name="map_address" value={editing?.map_address || ''} readOnly placeholder="Search or click the map to select a location" /></ValidatedField></div>
            <input type="hidden" name="latitude" value={editing?.latitude ?? ''} readOnly />
            <input type="hidden" name="longitude" value={editing?.longitude ?? ''} readOnly />
            <input type="hidden" name="place_id" value={editing?.place_id || ''} readOnly />
            <input type="hidden" name="administrator_id" value={editing?.administrator_id || ''} readOnly />
          </div>
        </div>
        <div className="d-flex justify-content-end gap-2 mt-3"><button type="button" className="btn btn-light rounded-pill px-4" onClick={() => setEditing(false)}>Cancel</button><button type="submit" className="btn btn-green rounded-pill px-4" disabled={busy}>{busy ? 'Saving…' : editing?.id ? 'Save changes' : 'Create branch'}</button></div>
      </ValidatedForm>
    </div>}
    <Suspense fallback={<div className="branch-map-loading" role="status">Loading branch map…</div>}>
      <BranchMapDashboard branches={branches} onOpenBranch={startEdit} onGetDirections={onGetDirections} />
    </Suspense>
    {!branches.length ? <EmptyState title="No branches registered" text="Create a branch to start assigning staff and shelter records." /> : <div className="row g-3">
      {branches.map((branch) => <div className="col-lg-6" key={branch.id}><article className="branch-card">
        <div className="d-flex justify-content-between align-items-start gap-3"><div><span className="eyebrow">BRANCH #{branch.id}</span><h2>{branch.name}</h2></div><span className={`status-badge ${branch.is_active ? 'badge-approved' : 'badge-rejected'}`}><span />{branch.is_active ? 'Active' : 'Inactive'}</span></div>
        <p><i className="bi bi-geo-alt me-2" />{branch.address}</p><p><i className="bi bi-telephone me-2" />{branch.phone} · {branch.email}</p>
        <p className="text-muted small mb-3">Administrator: {branch.administrator_name || 'Not assigned'} · Created {new Date(branch.created_at).toLocaleDateString()}</p>
        <div className="row g-2 branch-metrics"><div className="col-4"><strong>{branch.pet_count}</strong><span>Pets</span></div><div className="col-4"><strong>{branch.application_count}</strong><span>Applications</span></div><div className="col-4"><strong>{branch.rehoming_count}</strong><span>Rehoming</span></div></div>
        <div className="d-flex flex-wrap gap-2 mt-3"><button type="button" className="btn btn-sm btn-outline-green rounded-pill" onClick={() => startEdit(branch)}>Edit details</button><button type="button" className="btn btn-sm btn-outline-green rounded-pill" disabled={branch.latitude === null || branch.latitude === undefined || branch.longitude === null || branch.longitude === undefined} onClick={() => onGetDirections(branch.id)}><i className="bi bi-sign-turn-right me-1" />Get directions</button><button type="button" className={`btn btn-sm rounded-pill ${branch.is_active ? 'btn-outline-danger' : 'btn-outline-success'}`} disabled={busy} onClick={() => onUpdate(branch, { is_active: !branch.is_active })}>{branch.is_active ? 'Deactivate' : 'Activate'}</button></div>
      </article></div>)}
    </div>}
  </section>;
}

function ActivityPage({ activity, date, onDateChange, pagination, onPageChange }) {
  return (
    <section className="container page-section">
      <div className="page-title">
        <div><span className="eyebrow">SYSTEM MONITORING</span><h1>Recent activity</h1><p>Review account and shelter actions by date.</p></div>
      </div>
      <div className="activity-toolbar">
        <div className="activity-date-filter">
          <label className="form-label" htmlFor="activity-date">Filter by date</label>
          <input id="activity-date" className="form-control" type="date" value={date} onChange={(event) => onDateChange(event.target.value)} />
          {date && <button className="activity-clear-filter" type="button" onClick={() => onDateChange('')}>Clear date</button>}
        </div>
        <p className="activity-result-count" aria-live="polite">
          {pagination.total} {pagination.total === 1 ? 'activity' : 'activities'}{date ? ` on ${new Date(`${date}T00:00:00`).toLocaleDateString()}` : ''}
        </p>
      </div>
      <div className="table-card">
        <div className="activity-list">
          {activity.map((item) => <div className="activity-row" key={item.id}><div className="activity-icon"><i className="bi bi-activity" /></div><div><strong>{item.action.replaceAll('_', ' ')}</strong><p>{item.full_name || 'System'}{item.details ? ` · ${item.details}` : ''}</p></div><time>{new Date(item.created_at).toLocaleString()}</time></div>)}
          {!activity.length && <EmptyState title={date ? 'No activity on this date' : 'Nothing to show yet'} text={date ? 'Choose another date or clear the date filter.' : 'System activity will appear here.'} compact />}
        </div>
      </div>
      {pagination.total_pages > 1 && (
        <nav className="activity-pagination" aria-label="Activity pagination">
          <button className="btn btn-outline-green rounded-pill" type="button" disabled={pagination.page <= 1} onClick={() => onPageChange(pagination.page - 1)}>Previous</button>
          <span aria-live="polite">Page {pagination.page} of {pagination.total_pages}</span>
          <button className="btn btn-outline-green rounded-pill" type="button" disabled={pagination.page >= pagination.total_pages} onClick={() => onPageChange(pagination.page + 1)}>Next</button>
        </nav>
      )}
    </section>
  );
}

function MetricCard({ icon, label, value }) {
  return <div className="metric-card"><div className="metric-icon"><i className={`bi ${icon}`} /></div><span>{label}</span><strong>{value}</strong></div>;
}

function EmptyState({ title, text, compact = false }) {
  return <div className={`empty-state ${compact ? 'empty-compact' : ''}`}><span><i className="bi bi-heart" /></span><h3>{title}</h3><p>{text}</p></div>;
}

function Footer({ onBrowse }) {
  return <footer className="site-footer"><div className="container footer-main"><div className="brand-mark footer-brand"><span className="brand-icon"><i className="bi bi-heart-fill" /></span><span>happy<span className="brand-accent">tails</span><small>ANIMAL SHELTER</small></span></div><p>Every paw deserves a place to call home.<br />Find a friend, change a life.</p><button className="btn btn-outline-light rounded-pill px-4" onClick={onBrowse}>Meet the pets <i className="bi bi-arrow-right ms-2" /></button></div><div className="container footer-bottom"><span>© {new Date().getFullYear()} Happy Tails Animal Shelter</span><span>Made with <i className="bi bi-heart-fill" /> for every little heart.</span></div></footer>;
}

function ageLabel(months) {
  const value = Number(months) || 0;
  if (value < 12) return `${value} mo${value === 1 ? '' : 's'}`;
  const years = Math.floor(value / 12);
  const rem = value % 12;
  return `${years} yr${years === 1 ? '' : 's'}${rem ? ` ${rem} mo` : ''}`;
}

export default App;
