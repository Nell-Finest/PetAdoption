import { API_URL } from './api.js';

const page = { left: 16, right: 16, top: 36, bottom: 18 };

function text(value) {
  if (value === null || value === undefined || value === '') return 'Not provided';
  if (typeof value === 'boolean' || ['t','f','true','false'].includes(String(value).toLowerCase())) {
    return ['t','true'].includes(String(value).toLowerCase()) ? 'Yes' : 'No';
  }
  return String(value);
}

function dateTime(value) {
  if (!value) return 'Not provided';
  const parsed = new Date(String(value).replace(' ', 'T'));
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString();
}

function ageLabel(months) {
  const value = Number(months);
  if (!Number.isFinite(value)) return 'Not provided';
  if (value < 12) return `${value} month${value === 1 ? '' : 's'}`;
  const years = Math.floor(value / 12);
  const remainder = value % 12;
  return `${years} year${years === 1 ? '' : 's'}${remainder ? ` ${remainder} month${remainder === 1 ? '' : 's'}` : ''}`;
}

function safeReference(value) {
  return String(value || '').replace(/[^A-Za-z0-9-]/g, '') || 'record';
}

async function createPdf(title, reference) {
  const [{ jsPDF }, { default: autoTable }, { default: html2canvas }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    import('html2canvas'),
  ]);
  const brand = document.querySelector('.site-header .brand-mark');
  if (!brand) throw new Error('The system logo is not available on this page.');
  if (document.fonts?.ready) await document.fonts.ready;
  const logoCanvas = await html2canvas(brand, {
    backgroundColor: '#f8f7f1',
    logging: false,
    scale: 2,
    useCORS: true,
  });
  const logo = logoCanvas.toDataURL('image/png');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const generatedAt = new Date().toLocaleString();
  return { doc, autoTable, logo, title, reference, generatedAt, cursor: page.top };
}

function addSection(context, title, rows) {
  const body = rows.map(([label, value]) => [String(label), text(value)]);
  if (!body.length) return;
  context.autoTable(context.doc, {
    startY: context.cursor,
    margin: { left: page.left, right: page.right, top: page.top, bottom: page.bottom },
    head: [[{ content: title, colSpan: 2 }]],
    body,
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8, cellPadding: 3, overflow: 'linebreak', valign: 'top', textColor: [48, 62, 51] },
    headStyles: { fillColor: [63, 105, 76], fontSize: 9, fontStyle: 'bold', textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [247, 248, 244] },
    columnStyles: { 0: { cellWidth: 51, fontStyle: 'bold', textColor: [65, 88, 70] } },
    rowPageBreak: 'avoid',
    showHead: 'everyPage',
  });
  context.cursor = context.doc.lastAutoTable.finalY + 7;
}

function addDocumentChrome(context) {
  const { doc } = context;
  const totalPages = doc.internal.getNumberOfPages();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
    doc.setPage(pageNumber);
    doc.addImage(context.logo, 'PNG', page.left, 7, 48, 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(54, 80, 60);
    doc.text(context.title, 74, 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`Reference: ${context.reference}`, 74, 19);
    doc.setDrawColor(211, 220, 210);
    doc.line(page.left, 27, width - page.right, 27);
    doc.line(page.left, height - 14, width - page.right, height - 14);
    doc.setFontSize(7);
    doc.setTextColor(104, 119, 106);
    doc.text(`Happy Tails Animal Shelter · Generated ${context.generatedAt}`, page.left, height - 8);
    doc.text(`Page ${pageNumber} of ${totalPages}`, width - page.right, height - 8, { align: 'right' });
  }
}

function download(context, filename) {
  addDocumentChrome(context);
  context.doc.save(filename);
}

function applicationRows(application) {
  return [
    ['Full name', application.applicant_full_name || application.adopter_name],
    ['Email address', application.applicant_email || application.adopter_email],
    ['Contact number', application.applicant_phone || application.adopter_phone],
    ['Complete address', application.applicant_address || application.adopter_address],
    ['Age', application.applicant_age],
    ['Gender', application.applicant_gender],
    ['Occupation', application.occupation],
    ['User ID', application.adopter_id],
  ];
}

function applicationHistoryRows(history) {
  return history.map((event) => {
    const transition = event.from_status && event.from_status !== event.to_status
      ? `${event.from_status} to ${event.to_status}`
      : event.to_status;
    const notes = [
      event.changed_by ? `By: ${event.changed_by}` : 'By: System',
      event.public_note ? `Update: ${event.public_note}` : '',
      event.internal_note ? `Internal note: ${event.internal_note}` : '',
    ].filter(Boolean).join('\n');
    return [`${transition} · ${dateTime(event.created_at)}`, notes];
  });
}

export async function downloadApplicationPdf(detail) {
  const application = detail?.application;
  if (!application?.id) throw new Error('Application details are missing.');
  const reference = application.application_code || `APP-${String(application.id).padStart(6, '0')}`;
  const context = await createPdf('PET ADOPTION APPLICATION', reference);
  addSection(context, 'Application summary', [
    ['Application reference', reference],
    ['Date submitted', dateTime(application.created_at)],
    ['Current status', application.status],
    ['Last updated', dateTime(application.updated_at || application.created_at)],
  ]);
  addSection(context, 'Applicant information', applicationRows(application));
  addSection(context, 'Pet information', [
    ['Pet name', application.pet_name],
    ['Pet type', application.pet_type || application.pet_type_snapshot],
    ['Breed', application.pet_breed || application.pet_breed_snapshot],
    ['Age', ageLabel(application.pet_age_months ?? application.pet_age_months_snapshot)],
    ['Gender', application.pet_gender],
    ['Pet listing ID', application.pet_listing_id || application.pet_id],
    ['Listing status', application.pet_status],
  ]);
  if (application.submission_owner_id) {
    addSection(context, 'Pet owner information (administrator only)', [
      ['Owner user ID', application.submission_owner_id],
      ['Full name', application.pet_owner_name],
      ['Email address', application.pet_owner_email],
      ['Contact number', application.pet_owner_phone],
      ['Complete address', application.pet_owner_address],
    ]);
  }
  addSection(context, 'Adoption reasons', [
    ['Reason for choosing this pet', application.reason_for_pet],
    ['Adoption commitment', application.reason],
    ['Previous pet experience', application.pet_experience],
  ]);
  addSection(context, 'Home and living information', [
    ['Type of residence', application.housing_type],
    ['Housing arrangement', application.home_ownership],
    ['Fenced yard', application.fenced_yard],
    ['Household members', application.household_members],
    ['Household agrees', application.household_agrees],
    ['Other pets at home', application.has_other_pets],
    ['Other pet details', application.other_pets_details],
  ]);
  addSection(context, 'Pet care and responsibility', [
    ['Previous pet ownership', application.owned_pet_before],
    ['Currently has pets', application.currently_has_pets],
    ['Primary caregiver', application.caregiver_name],
    ['Hours pet is alone per day', application.hours_alone],
    ['Can provide food, shelter, and veterinary care', application.can_provide_care],
    ['Willing to provide medical care', application.willing_medical_care],
    ['Lifetime commitment', application.lifetime_commitment],
    ['Post-adoption monitoring', application.post_adoption_monitoring],
  ]);
  addSection(context, 'Declaration and agreement', [
    ['Declaration', 'I confirm the information provided is true and correct and understand that adopting a pet is a lifetime responsibility.'],
    ['Terms accepted', application.terms_accepted],
    ['Acknowledged on', dateTime(application.terms_accepted_at)],
    ['Signature', 'Digital acknowledgment recorded; no separate signature was submitted.'],
  ]);
  addSection(context, 'Uploaded application documents', (detail.documents || []).map((file) => [
    file.document_type.replaceAll('_', ' '),
    `${file.original_name} · ${Math.ceil(Number(file.size_bytes) / 1024)} KB · ${dateTime(file.created_at)}`,
  ]));
  addSection(context, 'Application review history', applicationHistoryRows(detail.history || []));
  addSection(context, 'Interview records', (detail.interviews || []).map((interview) => [
    `${interview.interview_status} · ${dateTime(interview.scheduled_at)}`,
    interview.assessment || 'No assessment recorded.',
  ]));
  download(context, `Adoption_Application_${safeReference(reference)}.pdf`);
}

function parseDetails(details) {
  if (!details) return {};
  if (typeof details === 'object') return details;
  try {
    return JSON.parse(details);
  } catch {
    return {};
  }
}

function rehomingHistoryRows(history) {
  return history.map((event) => {
    const details = parseDetails(event.details);
    const previous = details.previous || {};
    const current = details.current || {};
    const changes = Object.keys(current)
      .filter((key) => String(previous[key] ?? '') !== String(current[key] ?? ''))
      .map((key) => `${key.replaceAll('_', ' ')}: ${text(previous[key])} to ${text(current[key])}`);
    const files = (event.attachments || []).map((file) =>
      `${file.attachment_type === 'photo' ? 'Photo' : 'Supporting document'}: ${file.original_name} · ${Math.ceil(Number(file.size_bytes) / 1024)} KB`,
    );
    const note = [
      event.changed_by_name ? `By: ${event.changed_by_name}` : 'By: System',
      event.public_note ? `Message: ${event.public_note}` : '',
      ...changes,
      ...files,
    ].filter(Boolean).join('\n');
    const status = event.from_status && event.from_status !== event.to_status
      ? `${event.from_status} to ${event.to_status}`
      : event.to_status;
    return [`${status} · ${dateTime(event.created_at)}`, note || 'No additional notes recorded.'];
  });
}

async function loadPhoto(petId, photoPath) {
  const url = new URL(API_URL);
  url.searchParams.set('action', 'rehoming-photo');
  url.searchParams.set('pet_id', String(petId));
  url.searchParams.set('photo', photoPath);
  const response = await fetch(url, { credentials: 'include' });
  if (!response.ok) throw new Error(`A submitted pet photo could not be retrieved (HTTP ${response.status}).`);
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error('A submitted pet photo is not a supported image.');
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const drawing = canvas.getContext('2d');
    if (!drawing) throw new Error('The browser could not prepare a submitted pet photo for the PDF.');
    drawing.fillStyle = '#ffffff';
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    drawing.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/jpeg', 0.9), width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function addPhotoGallery(context, pet, photoPaths, photoNames) {
  if (!photoPaths.length) return;
  if (context.cursor + 12 > context.doc.internal.pageSize.getHeight() - page.bottom) {
    context.doc.addPage();
    context.cursor = page.top;
  }
  context.doc.setFont('helvetica', 'bold');
  context.doc.setFontSize(11);
  context.doc.setTextColor(54, 80, 60);
  context.doc.text('Submitted pet photos', page.left, context.cursor + 4);
  context.cursor += 10;

  const columnWidth = (context.doc.internal.pageSize.getWidth() - page.left - page.right - 8) / 2;
  const imageMaxHeight = 58;
  for (let index = 0; index < photoPaths.length; index += 2) {
    if (context.cursor + imageMaxHeight + 14 > context.doc.internal.pageSize.getHeight() - page.bottom) {
      context.doc.addPage();
      context.cursor = page.top + 2;
    }
    for (let column = 0; column < 2; column += 1) {
      const photoIndex = index + column;
      if (photoIndex >= photoPaths.length) continue;
      const photo = photoPaths[photoIndex];
      const x = page.left + column * (columnWidth + 8);
      const ratio = Math.min(columnWidth / photo.width, imageMaxHeight / photo.height);
      const imageWidth = photo.width * ratio;
      const imageHeight = photo.height * ratio;
      const imageX = x + (columnWidth - imageWidth) / 2;
      context.doc.setDrawColor(218, 226, 216);
      context.doc.roundedRect(x, context.cursor, columnWidth, imageMaxHeight + 12, 2, 2);
      context.doc.addImage(photo.data, 'JPEG', imageX, context.cursor + 2, imageWidth, imageHeight);
      context.doc.setFont('helvetica', 'normal');
      context.doc.setFontSize(7);
      context.doc.setTextColor(86, 101, 88);
      const caption = photoNames.get(photoPaths[photoIndex].path) || `${pet.name} photo ${photoIndex + 1}`;
      context.doc.text(caption, x + 3, context.cursor + imageMaxHeight + 8, { maxWidth: columnWidth - 6 });
    }
    context.cursor += imageMaxHeight + 17;
  }
}

export async function downloadRehomingPdf(pet) {
  if (!pet?.id || !pet.submission_owner_id) throw new Error('Rehoming submission details are missing.');
  const reference = `REH-${String(pet.id).padStart(6, '0')}`;
  const context = await createPdf('PET REHOMING SUBMISSION', reference);
  addSection(context, 'Submission summary', [
    ['Submission reference', reference],
    ['Submission date', dateTime(pet.created_at)],
    ['Current review status', pet.review_status],
    ['Pet availability', pet.status],
    ['Last reviewed', dateTime(pet.reviewed_at)],
  ]);
  addSection(context, 'Pet owner information', [
    ['Owner user ID', pet.submission_owner_id],
    ['Full name', pet.owner_name],
    ['Email address', pet.owner_email],
    ['Contact number', pet.owner_phone],
    ['Complete address', pet.owner_address],
  ]);
  addSection(context, 'Pet information', [
    ['Pet name', pet.name],
    ['Pet type', pet.type],
    ['Breed', pet.breed],
    ['Age', ageLabel(pet.age_months)],
    ['Gender', pet.gender],
    ['Size', pet.size],
    ['Color', pet.color],
    ['Health condition', pet.health_info],
    ['Vaccination status', pet.vaccination_status],
    ['Neutered / spayed', pet.neutered_status],
  ]);
  addSection(context, 'Rehoming information', [
    ['Reason for rehoming', pet.rehoming_reason],
    ['Pet description', pet.description],
    ['Additional review information', pet.review_note],
  ]);

  const photoPaths = [...new Set([
    ...(Array.isArray(pet.photos) ? pet.photos : []),
    pet.photo,
  ].filter((path) => typeof path === 'string' && path))];
  const photoNames = new Map();
  (pet.history || []).forEach((event) => (event.attachments || []).forEach((file) => {
    if (file.attachment_type === 'photo' && file.photo_path && !photoNames.has(file.photo_path)) {
      photoNames.set(file.photo_path, file.original_name);
    }
  }));
  const photos = await Promise.all(photoPaths.map(async (path) => ({
    ...await loadPhoto(pet.id, path),
    path,
  })));
  addPhotoGallery(context, pet, photos, photoNames);

  const supportingFiles = (pet.history || []).flatMap((event) => (event.attachments || [])
    .filter((file) => file.attachment_type === 'supporting_document')
    .map((file) => [
      `${event.to_status} · ${dateTime(file.created_at)}`,
      `${file.original_name} · ${file.mime_type} · ${Math.ceil(Number(file.size_bytes) / 1024)} KB`,
    ]));
  addSection(context, 'Supporting documents', supportingFiles);
  addSection(context, 'Administrative review history', rehomingHistoryRows(pet.history || []));
  download(context, `Pet_Rehoming_${safeReference(reference)}.pdf`);
}
