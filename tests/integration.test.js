import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import net from 'node:net';
import { after, before, test } from 'node:test';

const host = '127.0.0.1';
const port = 8765;
const projectDir = 'C:\\xampp\\htdocs\\PetAdoption';
const php = process.env.PHP_BINARY || 'C:\\xampp\\php\\php.exe';
const apiUrl = `http://${host}:${port}/api.php`;
const recoveryApiUrl = `http://[::1]:${port + 1}/api.php`;
let server;
let recoveryServer;
let smtpServer;
let smtpPort;
const smtpMessages = [];

function updateLatestPasswordReset(email, updates) {
  const statements = {
    expire: "UPDATE password_reset_tokens SET expires_at=NOW() - INTERVAL '1 second'",
    cooldown: "UPDATE password_reset_tokens SET resend_available_at=NOW() - INTERVAL '1 second'",
  };
  const statement = statements[updates];
  assert.ok(statement, 'password reset test update must be supported');
  const script = `
    $settings = require 'config.php';
    $db = $settings['db'];
    $pdo = new PDO(
      "pgsql:host={$db['host']};port={$db['port']};dbname={$db['name']};sslmode={$db['sslmode']}",
      $db['user'],
      $db['pass']
    );
    $query = $pdo->prepare("${statement} WHERE id = (
      SELECT id FROM password_reset_tokens
      WHERE request_email_hash=? ORDER BY id DESC LIMIT 1
    )");
    $query->execute([hash('sha256', strtolower($argv[1]))]);
    if ($query->rowCount() !== 1) exit(1);
  `;
  execFileSync(php, ['-r', script, '--', email], { cwd: projectDir, stdio: 'pipe' });
}

function createSmtpSink() {
  return net.createServer((socket) => {
    let buffer = '';
    let message = '';
    let readingMessage = false;
    socket.write('220 integration-test SMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);
        if (readingMessage) {
          if (line === '.') {
            readingMessage = false;
            smtpMessages.push(message);
            message = '';
            socket.write('250 Message accepted\r\n');
          } else {
            message += `${line.startsWith('..') ? line.slice(1) : line}\r\n`;
          }
        } else if (/^(EHLO|HELO)\b/i.test(line)) {
          socket.write('250-localhost\r\n250 SIZE 10485760\r\n');
        } else if (/^(MAIL FROM|RCPT TO)\b/i.test(line)) {
          socket.write('250 OK\r\n');
        } else if (line.toUpperCase() === 'DATA') {
          readingMessage = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (line.toUpperCase() === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });
}

function verificationCodeFromLatestEmail() {
  const message = smtpMessages.at(-1) || '';
  const decodedParts = [...message.matchAll(
    /Content-Transfer-Encoding:\s*base64\r?\n\r?\n((?:[A-Za-z0-9+/=]+\r?\n)+)/gi,
  )].map((match) => Buffer.from(match[1].replace(/\s/g, ''), 'base64').toString('utf8'));
  const content = decodedParts.join('\n');
  const counts = new Map();
  for (const match of content.matchAll(/\b\d{6}\b/g)) {
    counts.set(match[0], (counts.get(match[0]) || 0) + 1);
  }
  assert.ok(counts.size >= 1, 'verification email must contain a 6-digit code');
  const code = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return code;
}

function createSession() {
  return { cookie: '', csrf: '' };
}

function updateCookie(session, response) {
  const setCookie = response.headers.get('set-cookie');
  if (setCookie) session.cookie = setCookie.split(';', 1)[0];
}

async function request(session, action, { method = 'GET', data, params, form, baseUrl = apiUrl } = {}) {
  const url = new URL(baseUrl);
  url.searchParams.set('action', action);
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }

  const headers = {};
  if (session.cookie) headers.Cookie = session.cookie;
  if (!['GET', 'HEAD'].includes(method) && action !== 'register' && action !== 'login') {
    headers['X-CSRF-Token'] = session.csrf;
  }

  let body;
  if (form) body = form;
  else if (data !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(data);
  }

  const response = await fetch(url, { method, headers, body });
  updateCookie(session, response);
  const result = response.headers.get('content-type')?.includes('application/json')
    ? await response.json()
    : await response.arrayBuffer();
  return { status: response.status, result };
}

function recoveryRequest(session, action, options = {}) {
  return request(session, action, { ...options, baseUrl: recoveryApiUrl });
}

function applicationForm(petId, overrides = {}) {
  const form = new FormData();
  const fields = {
    pet_id: petId,
    applicant_full_name: 'Integration Adopter Updated',
    applicant_age: '29',
    applicant_gender: 'Prefer not to say',
    applicant_phone: '+60 87654321',
    applicant_email: globalThis.integration.email,
    applicant_address: 'Updated address, test city',
    occupation: 'Engineer',
    reason_for_pet: 'This pet is a good match for my home and lifestyle.',
    reason: 'I can provide a safe and loving home for the entire lifetime of this pet.',
    housing_type: 'House',
    home_ownership: 'Owned',
    fenced_yard: 'true',
    household_members: '2',
    household_agrees: 'true',
    has_other_pets: 'false',
    owned_pet_before: 'true',
    currently_has_pets: 'false',
    caregiver_name: 'Integration Adopter',
    hours_alone: '4',
    can_provide_care: 'true',
    willing_medical_care: 'true',
    lifetime_commitment: 'true',
    post_adoption_monitoring: 'true',
    terms_accepted: 'true',
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) form.set(key, String(value));
  if (!Object.hasOwn(overrides, 'valid_id')) {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=', 'base64');
    form.set('valid_id', new Blob([png], { type: 'image/png' }), 'valid-id.png');
  }
  return form;
}

function ownerPetForm(name) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    name,
    type: 'Cat',
    breed: 'Integration mix',
    age_months: '18',
    gender: 'Female',
    size: 'Small',
    color: 'Gray',
    health_info: 'Healthy and active.',
    vaccination_status: 'Yes',
    neutered_status: 'Unknown',
    description: 'A friendly cat looking for a calm and loving home.',
    rehoming_reason: 'A change in our living situation means we can no longer provide the care she needs.',
  })) form.set(key, value);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=', 'base64');
  form.append('photos[]', new Blob([png], { type: 'image/png' }), 'pet-one.png');
  form.append('photos[]', new Blob([png], { type: 'image/png' }), 'pet-two.png');
  return form;
}

function ownerPetResponseForm(name, response, includeFiles = true) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    name,
    type: 'Cat',
    breed: 'Integration mix',
    age_months: '18',
    gender: 'Female',
    size: 'Small',
    color: 'Gray',
    health_info: 'Healthy and active.',
    vaccination_status: 'Yes',
    neutered_status: 'Unknown',
    description: 'A friendly cat looking for a calm and loving home.',
    rehoming_reason: 'A change in our living situation means we can no longer provide the care she needs.',
    response_message: response,
  })) form.set(key, value);
  if (includeFiles) {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=', 'base64');
    form.append('photos[]', new Blob([png], { type: 'image/png' }), 'response-photo.png');
    form.append('supporting_documents[]', new Blob([png], { type: 'image/png' }), 'vaccination-record.png');
  }
  return form;
}

async function waitForServer(url = apiUrl) {
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const response = await fetch(`${url}?action=me`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('PHP integration server did not start');
}

before(async () => {
  smtpServer = createSmtpSink();
  await new Promise((resolve, reject) => {
    smtpServer.once('error', reject);
    smtpServer.listen(0, host, resolve);
  });
  smtpPort = smtpServer.address().port;
  server = spawn(php, ['-S', `${host}:${port}`, '-t', projectDir], {
    cwd: projectDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      MAIL_HOST: host,
      MAIL_PORT: String(smtpPort),
      MAIL_USERNAME: '',
      MAIL_PASSWORD: '',
      MAIL_ENCRYPTION: 'none',
      MAIL_FROM_ADDRESS: 'no-reply@example.test',
      MAIL_FROM_NAME: 'Happy Tails Integration Test',
    },
  });
  recoveryServer = spawn(php, ['-S', `[::1]:${port + 1}`, '-t', projectDir], {
    cwd: projectDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      MAIL_HOST: host,
      MAIL_PORT: String(smtpPort),
      MAIL_USERNAME: '',
      MAIL_PASSWORD: '',
      MAIL_ENCRYPTION: 'none',
      MAIL_FROM_ADDRESS: 'no-reply@example.test',
      MAIL_FROM_NAME: 'Happy Tails Integration Test',
    },
  });
  await waitForServer();
  await waitForServer(recoveryApiUrl);
});

after(async () => {
  if (server && !server.killed) server.kill();
  if (recoveryServer && !recoveryServer.killed) recoveryServer.kill();
  if (smtpServer?.listening) await new Promise((resolve) => smtpServer.close(resolve));
});

test('public and authentication integration flows', async () => {
  const publicSession = createSession();
  const pets = await request(publicSession, 'pets');
  assert.equal(pets.status, 200);
  assert.ok(Array.isArray(pets.result.pets));
  const paginatedPets = await request(publicSession, 'pets', { params: { page: 1, per_page: 8 } });
  assert.equal(paginatedPets.status, 200);
  assert.ok(Array.isArray(paginatedPets.result.pets));

  const me = await request(publicSession, 'me');
  assert.equal(me.status, 200);
  assert.equal(me.result.user, null);
  publicSession.csrf = me.result.csrf_token;

  const unique = Date.now();
  const email = `integration-${unique}@example.test`;
  const password = 'Integration@123';
  const missingTerms = await request(publicSession, 'register', {
    method: 'POST',
    data: { full_name: 'Terms Test', email, password },
  });
  assert.equal(missingTerms.status, 422);

  const separateOwnerRole = await request(publicSession, 'register', {
    method: 'POST',
    data: { full_name: 'Terms Test', email, password, role: 'pet_owner', terms_accepted: true },
  });
  assert.equal(separateOwnerRole.status, 422);

  const declinedTerms = await request(publicSession, 'register', {
    method: 'POST',
    data: { full_name: 'Terms Test', email, password, confirm_password: password, phone: '+60 12345678', terms_accepted: false },
  });
  assert.equal(declinedTerms.status, 422);

  const mismatchedPassword = await request(publicSession, 'register', {
    method: 'POST',
    data: {
      full_name: 'Terms Test',
      email,
      password,
      confirm_password: 'Different@123',
      phone: '+60 12345678',
      terms_accepted: true,
    },
  });
  assert.equal(mismatchedPassword.status, 422);
  assert.equal(smtpMessages.length, 0);

  const registered = await request(publicSession, 'register', {
    method: 'POST',
    data: {
      full_name: 'Integration Adopter',
      email,
      password,
      confirm_password: password,
      phone: '+60 12345678',
      address: 'Test address',
      terms_accepted: true,
    },
  });
  assert.equal(registered.status, 201);
  assert.equal(Object.hasOwn(registered.result, 'code'), false);
  const pendingLogin = await request(publicSession, 'login', { method: 'POST', data: { email, password } });
  assert.equal(pendingLogin.status, 403);
  const verificationCode = verificationCodeFromLatestEmail();
  assert.match(verificationCode, /^\d{6}$/);
  assert.equal(JSON.stringify(registered.result).includes(verificationCode), false);

  const earlyResend = await request(publicSession, 'email-verification-resend', {
    method: 'POST',
    data: { email },
  });
  assert.equal(earlyResend.status, 200);
  assert.equal(smtpMessages.length, 1);

  const wrongCode = await request(publicSession, 'email-verification', {
    method: 'POST',
    data: { email, code: verificationCode === '000000' ? '111111' : '000000' },
  });
  assert.equal(wrongCode.status, 422);
  const verified = await request(publicSession, 'email-verification', {
    method: 'POST',
    data: { email, code: verificationCode },
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.result.message, 'Email successfully verified! Your account is now active.');
  assert.equal(Object.hasOwn(verified.result, 'code'), false);
  const reusedCode = await request(publicSession, 'email-verification', {
    method: 'POST',
    data: { email, code: verificationCode },
  });
  assert.equal(reusedCode.status, 422);

  const duplicate = await request(publicSession, 'register', {
    method: 'POST',
    data: { full_name: 'Duplicate', email, password, confirm_password: password, phone: '+60 12345678', terms_accepted: true },
  });
  assert.equal(duplicate.status, 409);

  const login = await request(publicSession, 'login', {
    method: 'POST',
    data: { email, password },
  });
  assert.equal(login.status, 200);
  assert.equal(login.result.user.role, 'adopter');
  publicSession.csrf = login.result.csrf_token;

  const profile = await request(publicSession, 'profile', {
    method: 'PUT',
    data: {
      full_name: 'Integration Adopter Updated',
      email,
      phone: '+60 87654321',
      address: 'Updated address',
    },
  });
  assert.equal(profile.status, 200);
  assert.equal(profile.result.user.full_name, 'Integration Adopter Updated');
  const emailChange = await request(publicSession, 'profile', {
    method: 'PUT',
    data: {
      full_name: profile.result.user.full_name,
      email: `changed-${email}`,
      phone: profile.result.user.phone,
      address: profile.result.user.address,
    },
  });
  assert.equal(emailChange.status, 422);

  const duplicateEmailChange = await request(publicSession, 'email-change-request', {
    method: 'POST',
    data: { email: 'admin@petadopt.test' },
  });
  assert.equal(duplicateEmailChange.status, 409);

  const newEmail = `updated-${email}`;
  const emailChangeRequested = await request(publicSession, 'email-change-request', {
    method: 'POST',
    data: { email: newEmail },
  });
  assert.equal(emailChangeRequested.status, 201);
  const emailChangeCode = verificationCodeFromLatestEmail();
  const emailChanged = await request(publicSession, 'email-verification', {
    method: 'POST',
    data: { email: newEmail, code: emailChangeCode, purpose: 'email_change' },
  });
  assert.equal(emailChanged.status, 200);
  assert.equal(emailChanged.result.user.email, newEmail);
  const updatedSessionUser = await request(publicSession, 'me');
  assert.equal(updatedSessionUser.result.user.email, newEmail);

  const passwordChanged = await request(publicSession, 'password', {
    method: 'POST',
    data: { current_password: password, new_password: 'Integration@456' },
  });
  assert.equal(passwordChanged.status, 200);

  const wrongPassword = await request(publicSession, 'password', {
    method: 'POST',
    data: { current_password: 'wrong password', new_password: 'Integration@789' },
  });
  assert.equal(wrongPassword.status, 422);

  const invalidRecoveryEmail = await recoveryRequest(publicSession, 'password-reset-request', {
    method: 'POST',
    data: { email: 'not-an-email' },
  });
  assert.equal(invalidRecoveryEmail.status, 422);
  const unknownRecovery = await recoveryRequest(publicSession, 'password-reset-request', {
    method: 'POST',
    data: { email: `unknown-${unique}@example.test` },
  });
  assert.equal(unknownRecovery.status, 200);
  const recoveryRequestResult = await recoveryRequest(publicSession, 'password-reset-request', {
    method: 'POST',
    data: { email: newEmail },
  });
  assert.equal(recoveryRequestResult.status, 200);
  assert.equal(recoveryRequestResult.result.message, unknownRecovery.result.message);
  const expiredCode = verificationCodeFromLatestEmail();
  updateLatestPasswordReset(newEmail, 'expire');
  const expiredRecoveryCode = await recoveryRequest(publicSession, 'password-reset-verify', {
    method: 'POST',
    data: { email: newEmail, code: expiredCode },
  });
  assert.equal(expiredRecoveryCode.status, 422);
  const retryRecoveryRequest = await recoveryRequest(publicSession, 'password-reset-request', {
    method: 'POST',
    data: { email: newEmail },
  });
  assert.equal(retryRecoveryRequest.status, 200);
  const recoveryEmailCount = smtpMessages.length;
  const earlyRecoveryResend = await recoveryRequest(publicSession, 'password-reset-request', {
    method: 'POST',
    data: { email: newEmail },
  });
  assert.equal(earlyRecoveryResend.status, 200);
  assert.equal(smtpMessages.length, recoveryEmailCount);
  const invalidatedByResendCode = verificationCodeFromLatestEmail();
  updateLatestPasswordReset(newEmail, 'cooldown');
  const resentRecovery = await recoveryRequest(publicSession, 'password-reset-request', {
    method: 'POST',
    data: { email: newEmail },
  });
  assert.equal(resentRecovery.status, 200);
  assert.equal(smtpMessages.length, recoveryEmailCount + 1);
  const resetCode = verificationCodeFromLatestEmail();
  const invalidatedRecoveryCode = await recoveryRequest(publicSession, 'password-reset-verify', {
    method: 'POST',
    data: { email: newEmail, code: invalidatedByResendCode },
  });
  assert.equal(invalidatedRecoveryCode.status, 422);

  const incorrectRecoveryCode = await recoveryRequest(publicSession, 'password-reset-verify', {
    method: 'POST',
    data: { email: newEmail, code: resetCode === '000000' ? '111111' : '000000' },
  });
  assert.equal(incorrectRecoveryCode.status, 422);
  const verifiedRecoveryCode = await recoveryRequest(publicSession, 'password-reset-verify', {
    method: 'POST',
    data: { email: newEmail, code: resetCode },
  });
  assert.equal(verifiedRecoveryCode.status, 200);
  assert.match(verifiedRecoveryCode.result.reset_token, /^[a-f0-9]{64}$/);
  const reusedRecoveryCode = await recoveryRequest(publicSession, 'password-reset-verify', {
    method: 'POST',
    data: { email: newEmail, code: resetCode },
  });
  assert.equal(reusedRecoveryCode.status, 422);

  const weakResetPassword = await recoveryRequest(publicSession, 'password-reset-complete', {
    method: 'POST',
    data: {
      email: newEmail,
      reset_token: verifiedRecoveryCode.result.reset_token,
      new_password: 'weak',
      confirm_password: 'weak',
    },
  });
  assert.equal(weakResetPassword.status, 422);
  const mismatchedResetPassword = await recoveryRequest(publicSession, 'password-reset-complete', {
    method: 'POST',
    data: {
      email: newEmail,
      reset_token: verifiedRecoveryCode.result.reset_token,
      new_password: 'Integration@789',
      confirm_password: 'Integration@987',
    },
  });
  assert.equal(mismatchedResetPassword.status, 422);
  const reusedPassword = await recoveryRequest(publicSession, 'password-reset-complete', {
    method: 'POST',
    data: {
      email: newEmail,
      reset_token: verifiedRecoveryCode.result.reset_token,
      new_password: 'Integration@456',
      confirm_password: 'Integration@456',
    },
  });
  assert.equal(reusedPassword.status, 422);

  const concurrentSession = createSession();
  const concurrentCsrf = await request(concurrentSession, 'me');
  concurrentSession.csrf = concurrentCsrf.result.csrf_token;
  const concurrentLogin = await request(concurrentSession, 'login', {
    method: 'POST',
    data: { email: newEmail, password: 'Integration@456' },
  });
  assert.equal(concurrentLogin.status, 200);
  concurrentSession.csrf = concurrentLogin.result.csrf_token;

  const messagesBeforePasswordChange = smtpMessages.length;
  const completedReset = await recoveryRequest(publicSession, 'password-reset-complete', {
    method: 'POST',
    data: {
      email: newEmail,
      reset_token: verifiedRecoveryCode.result.reset_token,
      new_password: 'Integration@789',
      confirm_password: 'Integration@789',
    },
  });
  assert.equal(completedReset.status, 200);
  assert.equal(smtpMessages.length, messagesBeforePasswordChange + 1);
  const reusedResetToken = await recoveryRequest(publicSession, 'password-reset-complete', {
    method: 'POST',
    data: {
      email: newEmail,
      reset_token: verifiedRecoveryCode.result.reset_token,
      new_password: 'Another@123',
      confirm_password: 'Another@123',
    },
  });
  assert.equal(reusedResetToken.status, 422);
  const oldPasswordLogin = await request(publicSession, 'login', {
    method: 'POST',
    data: { email: newEmail, password: 'Integration@456' },
  });
  assert.equal(oldPasswordLogin.status, 401);
  const recoveredLogin = await request(publicSession, 'login', {
    method: 'POST',
    data: { email: newEmail, password: 'Integration@789' },
  });
  assert.equal(recoveredLogin.status, 200);
  publicSession.csrf = recoveredLogin.result.csrf_token;
  const revokedSession = await request(concurrentSession, 'me');
  assert.equal(revokedSession.result.user, null);

  const attemptLimitRequest = await recoveryRequest(publicSession, 'password-reset-request', {
    method: 'POST',
    data: { email: newEmail },
  });
  assert.equal(attemptLimitRequest.status, 200);
  const limitedCode = verificationCodeFromLatestEmail();
  let finalWrongAttempt;
  for (let attempt = 0; attempt < 5; attempt++) {
    finalWrongAttempt = await recoveryRequest(publicSession, 'password-reset-verify', {
      method: 'POST',
      data: { email: newEmail, code: limitedCode === '000000' ? '111111' : '000000' },
    });
  }
  assert.equal(finalWrongAttempt.status, 429);

  globalThis.integration = { publicSession, email: newEmail, password: 'Integration@789' };
});

test('staff pet, health, filtering, and authorization flows', async () => {
  const staff = createSession();
  const login = await request(staff, 'login', {
    method: 'POST',
    data: { email: 'staff@petadopt.test', password: 'Staff@12345' },
  });
  assert.equal(login.status, 200);
  staff.csrf = login.result.csrf_token;

  const deniedStats = await request(createSession(), 'stats');
  assert.equal(deniedStats.status, 401);

  const listAll = await request(staff, 'pets', { params: { all: 1 } });
  assert.equal(listAll.status, 200);
  assert.ok(Array.isArray(listAll.result.pets));

  const form = new FormData();
  form.set('name', `Integration Pet ${Date.now()}`);
  form.set('type', 'Dog');
  form.set('breed', 'Test mix');
  form.set('age_months', '12');
  form.set('gender', 'Female');
  form.set('size', 'Medium');
  form.set('color', 'Brown');
  form.set('description', 'Integration test profile');
  form.set('health_info', 'Healthy');
  form.set('status', 'Available');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=', 'base64');
  form.set('photo', new Blob([png], { type: 'image/png' }), 'integration-pet.png');

  const created = await request(staff, 'pets', { method: 'POST', form });
  assert.equal(created.status, 201);
  assert.ok(created.result.id);
  const petId = created.result.id;

  const detail = await request(staff, 'pet', { params: { id: petId } });
  assert.equal(detail.status, 200);
  assert.equal(detail.result.pet.status, 'Available');

  const health = await request(staff, 'health', {
    method: 'POST',
    data: {
      pet_id: petId,
      record_type: 'Vaccination',
      title: 'Integration vaccination',
      notes: 'Test record',
      record_date: '2026-11-23',
      next_due_date: '2027-11-23',
      veterinarian: 'Test Vet',
    },
  });
  assert.equal(health.status, 201);

  const records = await request(staff, 'health', { params: { pet_id: petId } });
  assert.equal(records.status, 200);
  assert.equal(records.result.records.length, 1);

  const deletedRecord = await request(staff, 'health-record', {
    method: 'DELETE',
    params: { id: records.result.records[0].id },
  });
  assert.equal(deletedRecord.status, 200);

  const edited = await request(staff, 'pet', {
    method: 'POST',
    params: { id: petId },
    form: (() => {
      const editForm = new FormData();
      editForm.set('name', 'Integration Pet Updated');
      editForm.set('type', 'Dog');
      editForm.set('breed', 'Test mix');
      editForm.set('age_months', '18');
      editForm.set('gender', 'Female');
      editForm.set('size', 'Medium');
      editForm.set('color', 'Brown');
      editForm.set('description', 'Updated integration profile');
      editForm.set('health_info', 'Healthy');
      editForm.set('status', 'Available');
      return editForm;
    })(),
  });
  assert.equal(edited.status, 200);

  globalThis.integration.petId = petId;
  globalThis.integration.staff = staff;
});

test('adoption application and approval workflow', async () => {
  const { publicSession: adopter, petId, staff } = globalThis.integration;

  const staffSubmission = await request(staff, 'applications', {
    method: 'POST',
    data: { pet_id: petId, reason: 'I can provide a safe and loving home.', housing_type: 'House', has_other_pets: false },
  });
  assert.equal(staffSubmission.status, 403);

  const shortReason = await request(adopter, 'applications', {
    method: 'POST',
    form: applicationForm(petId, { reason: 'I like pets.' }),
  });
  assert.equal(shortReason.status, 422);

  const invalidHousing = await request(adopter, 'applications', {
    method: 'POST',
    form: applicationForm(petId, { housing_type: 'Treehouse' }),
  });
  assert.equal(invalidHousing.status, 422);

  const invalidPetAnswer = await request(adopter, 'applications', {
    method: 'POST',
    form: applicationForm(petId, { has_other_pets: 'sometimes' }),
  });
  assert.equal(invalidPetAnswer.status, 422);

  const missingIdForm = applicationForm(petId);
  missingIdForm.delete('valid_id');
  const missingId = await request(adopter, 'applications', { method: 'POST', form: missingIdForm });
  assert.equal(missingId.status, 422);

  const unacceptedTerms = await request(adopter, 'applications', {
    method: 'POST',
    form: applicationForm(petId, { terms_accepted: 'false' }),
  });
  assert.equal(unacceptedTerms.status, 422);

  const submitted = await request(adopter, 'applications', {
    method: 'POST',
    form: applicationForm(petId),
  });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.result));
  assert.match(submitted.result.application_code, /^APP-\d{6}$/);

  const duplicate = await request(adopter, 'applications', {
    method: 'POST',
    form: applicationForm(petId),
  });
  assert.equal(duplicate.status, 409);

  const adopterApplications = await request(adopter, 'applications');
  assert.equal(adopterApplications.status, 200);
  const application = adopterApplications.result.applications.find((item) => item.pet_id === petId);
  assert.ok(application);
  assert.equal(application.reason, 'I can provide a safe and loving home for the entire lifetime of this pet.');

  const pendingDetail = await request(adopter, 'application', { params: { id: application.id } });
  assert.equal(pendingDetail.status, 200);
  assert.equal(pendingDetail.result.application.applicant_full_name, 'Integration Adopter Updated');
  assert.equal(pendingDetail.result.history[0].to_status, 'Pending');
  assert.equal(pendingDetail.result.documents.length, 1);
  const documentId = pendingDetail.result.documents[0].id;
  const document = await request(adopter, 'application-document', { params: { id: documentId } });
  assert.equal(document.status, 200);
  assert.ok(document.result.byteLength > 0);
  const downloadedDocument = await request(adopter, 'application-document', { params: { id: documentId, download: 1 } });
  assert.equal(downloadedDocument.status, 200);
  assert.equal(downloadedDocument.result.byteLength, document.result.byteLength);
  const anonymousDetail = await request(createSession(), 'application', { params: { id: application.id } });
  assert.equal(anonymousDetail.status, 401);
  const anonymousDocument = await request(createSession(), 'application-document', { params: { id: documentId } });
  assert.equal(anonymousDocument.status, 401);

  const filtered = await request(staff, 'applications', { params: { search: submitted.result.application_code, status: 'Pending' } });
  assert.equal(filtered.status, 200);
  assert.equal(filtered.result.applications.length, 1);

  const addedNote = await request(staff, 'application-note', {
    method: 'POST',
    params: { id: application.id },
    data: { note: 'Internal integration note.' },
  });
  assert.equal(addedNote.status, 201);
  const staffDetail = await request(staff, 'application', { params: { id: application.id } });
  assert.equal(staffDetail.status, 200);
  assert.ok(staffDetail.result.history.some((item) => item.internal_note === 'Internal integration note.'));
  const adopterDetailWithNote = await request(adopter, 'application', { params: { id: application.id } });
  assert.ok(adopterDetailWithNote.result.history.every((item) => !Object.hasOwn(item, 'internal_note')));

  const interviewAt = new Date(Date.now() + 86400000).toISOString().slice(0, 16);
  const interview = await request(staff, 'application-interview', {
    method: 'POST',
    params: { application_id: application.id },
    data: { scheduled_at: interviewAt, assessment: 'Integration assessment.', interview_status: 'Scheduled' },
  });
  assert.equal(interview.status, 201, JSON.stringify(interview.result));
  const adopterInterview = await request(adopter, 'application', { params: { id: application.id } });
  assert.equal(adopterInterview.result.interviews[0].assessment, '');
  const staffInterview = await request(staff, 'application', { params: { id: application.id } });
  assert.equal(staffInterview.result.interviews[0].assessment, 'Integration assessment.');

  const underReview = await request(staff, 'application', {
    method: 'PUT',
    params: { id: application.id },
    data: { status: 'Under Review', staff_remarks: 'Integration review' },
  });
  assert.equal(underReview.status, 200);

  const forInterview = await request(staff, 'application', {
    method: 'PUT',
    params: { id: application.id },
    data: { status: 'For Interview', staff_remarks: 'Interview scheduled.' },
  });
  assert.equal(forInterview.status, 200);

  const approved = await request(staff, 'application', {
    method: 'PUT',
    params: { id: application.id },
    data: { status: 'Approved', staff_remarks: 'Approved in integration test' },
  });
  assert.equal(approved.status, 200);

  const approvedDetail = await request(adopter, 'pet', { params: { id: petId } });
  assert.equal(approvedDetail.status, 200);
  assert.equal(approvedDetail.result.pet.status, 'Adopted');

  const history = await request(adopter, 'history');
  assert.equal(history.status, 200);
  assert.ok(history.result.history.some((item) => item.pet_id === petId));

  const changedFinalDecision = await request(staff, 'application', {
    method: 'PUT',
    params: { id: application.id },
    data: { status: 'Rejected', staff_remarks: 'Must remain approved' },
  });
  assert.equal(changedFinalDecision.status, 409);

  const stats = await request(staff, 'stats');
  assert.equal(stats.status, 200);
  assert.ok(stats.result.stats.adoptions >= 1);
});

test('admin account and activity flows', async () => {
  const staffAnalytics = await request(globalThis.integration.staff, 'analytics');
  assert.equal(staffAnalytics.status, 403);

  const admin = createSession();
  const login = await request(admin, 'login', {
    method: 'POST',
    data: { email: 'admin@petadopt.test', password: 'Admin@12345' },
  });
  assert.equal(login.status, 200);
  admin.csrf = login.result.csrf_token;

  const analytics = await request(admin, 'analytics');
  assert.equal(analytics.status, 200);
  assert.ok(analytics.result.analytics.totals.users >= 1);
  assert.ok(analytics.result.analytics.totals.applications >= 1);
  assert.equal(analytics.result.analytics.monthly.length, 6);
  assert.ok(analytics.result.analytics.users_by_role.some((row) => row.role === 'admin'));
  assert.ok(Array.isArray(analytics.result.analytics.reviewers));
  assert.ok(Array.isArray(analytics.result.analytics.trends));
  assert.ok(Object.hasOwn(analytics.result.analytics.all_time_totals, 'needs_information_submissions'));

  const filteredAnalytics = await request(admin, 'analytics', {
    params: { period: 'last_7_days', pet_type: 'Dog' },
  });
  assert.equal(filteredAnalytics.status, 200);
  assert.equal(filteredAnalytics.result.analytics.filters.pet_type, 'Dog');
  const invalidAnalyticsFilter = await request(admin, 'analytics', {
    params: { period: 'last_7_days', pet_type: 'Wolf' },
  });
  assert.equal(invalidAnalyticsFilter.status, 422);

  const petReport = await request(admin, 'analytics-report', {
    params: { report: 'pets', period: 'last_30_days', per_page: 1 },
  });
  assert.equal(petReport.status, 200);
  assert.equal(petReport.result.report.pagination.per_page, 1);
  assert.ok(!petReport.result.report.columns.includes('submission_owner_id'));
  assert.ok(!petReport.result.report.columns.includes('owner_email'));
  const invalidReport = await request(admin, 'analytics-report', {
    params: { report: 'unknown', period: 'last_30_days' },
  });
  assert.equal(invalidReport.status, 422);
  const staffReport = await request(globalThis.integration.staff, 'analytics-report');
  assert.equal(staffReport.status, 403);

  const users = await request(admin, 'users');
  assert.equal(users.status, 200);
  const adopter = users.result.users.find((item) => item.email === globalThis.integration.email);
  assert.ok(adopter);

  const activity = await request(admin, 'activity');
  assert.equal(activity.status, 200);
  assert.ok(Array.isArray(activity.result.activity));
  assert.ok(activity.result.activity.length >= 1);
  assert.equal(activity.result.pagination.page, 1);
  assert.equal(activity.result.pagination.per_page, 20);
  assert.ok(activity.result.pagination.total >= activity.result.activity.length);

  const activityDate = activity.result.activity[0].created_at.slice(0, 10);
  const datedActivity = await request(admin, 'activity', { params: { date: activityDate, page: 1 } });
  assert.equal(datedActivity.status, 200);
  assert.ok(datedActivity.result.activity.length >= 1);
  assert.ok(datedActivity.result.activity.every((item) => item.created_at.slice(0, 10) === activityDate));
  assert.equal(datedActivity.result.pagination.date, activityDate);

  const invalidDate = await request(admin, 'activity', { params: { date: '2026-02-31' } });
  assert.equal(invalidDate.status, 422);
  const invalidPage = await request(admin, 'activity', { params: { page: 0 } });
  assert.equal(invalidPage.status, 422);

  const deactivated = await request(admin, 'users', {
    method: 'PUT',
    params: { id: adopter.id },
    data: { role: 'adopter', is_active: false },
  });
  assert.equal(deactivated.status, 200, JSON.stringify(deactivated.result));

  const reactivated = await request(admin, 'users', {
    method: 'PUT',
    params: { id: adopter.id },
    data: { role: 'adopter', is_active: true },
  });
  assert.equal(reactivated.status, 200);

  const invalidBranch = await request(admin, 'branches', {
    method: 'POST',
    data: { name: 'Invalid Branch', address: 'Test address', phone: '+60 12345678', email: 'not-an-email' },
  });
  assert.equal(invalidBranch.status, 422);

  const activeBranches = await request(admin, 'branches');
  assert.ok(activeBranches.result.branches.length > 0);
  const investigatorBranchId = activeBranches.result.branches[0].id;
  const assignedInvestigator = await request(admin, 'users', {
    method: 'PUT',
    params: { id: adopter.id },
    data: { role: 'investigator', branch_id: investigatorBranchId, is_active: true },
  });
  assert.equal(assignedInvestigator.status, 200);

  const investigator = createSession();
  const investigatorLogin = await request(investigator, 'login', {
    method: 'POST',
    data: { email: globalThis.integration.email, password: globalThis.integration.password },
  });
  assert.equal(investigatorLogin.status, 200);
  assert.equal(investigatorLogin.result.user.role, 'investigator');
  investigator.csrf = investigatorLogin.result.csrf_token;
  assert.equal((await request(investigator, 'stats')).status, 200);
  assert.equal((await request(investigator, 'pets', { params: { all: 1 } })).status, 200);
  assert.equal((await request(investigator, 'users')).status, 403);
  assert.equal((await request(investigator, 'analytics')).status, 403);

  const restoredAdopter = await request(admin, 'users', {
    method: 'PUT',
    params: { id: adopter.id },
    data: { role: 'adopter', branch_id: null, is_active: true },
  });
  assert.equal(restoredAdopter.status, 200);
});

test('pet-owner submission review and adoption inquiry workflow', async () => {
  const ownerSession = globalThis.integration.publicSession;
  const unique = Date.now();
  assert.equal((await request(ownerSession, 'me')).result.user.role, 'adopter');

  const petName = `Owner Pet ${unique}`;
  const submitted = await request(ownerSession, 'owner-pets', { method: 'POST', form: ownerPetForm(petName) });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.result));
  const petId = submitted.result.id;
  globalThis.integration.owner = ownerSession;
  globalThis.integration.ownerPetId = petId;

  const publicListing = await request(createSession(), 'pets', { params: { search: petName } });
  assert.equal(publicListing.status, 200);
  assert.equal(publicListing.result.pets.length, 0);
  const hiddenDetail = await request(createSession(), 'pet', { params: { id: petId } });
  assert.equal(hiddenDetail.status, 404);
  const ownerList = await request(ownerSession, 'owner-pets');
  assert.equal(ownerList.status, 200);
  assert.equal(ownerList.result.pets[0].review_status, 'Pending');
  assert.equal(ownerList.result.pets[0].photos.length, 2);

  const admin = createSession();
  const adminLogin = await request(admin, 'login', {
    method: 'POST',
    data: { email: 'admin@petadopt.test', password: 'Admin@12345' },
  });
  assert.equal(adminLogin.status, 200);
  admin.csrf = adminLogin.result.csrf_token;
  const initialOwnerNotifications = await request(ownerSession, 'notifications');
  assert.ok(initialOwnerNotifications.result.notifications.some((item) => item.title === 'Pet submission received' && Number(item.pet_id) === Number(petId)));
  const pending = await request(admin, 'owner-pets');
  assert.ok(pending.result.pets.some((pet) => Number(pet.id) === Number(petId)));
  const initialAdminNotifications = await request(admin, 'notifications');
  assert.ok(initialAdminNotifications.result.notifications.some((item) => item.title === 'New pet submission' && Number(item.pet_id) === Number(petId)));
  const requestedInfo = await request(admin, 'owner-pet-review', {
    method: 'POST',
    params: { id: petId },
    data: { review_status: 'Needs More Information', review_note: 'Please confirm the vaccination date.' },
  });
  assert.equal(requestedInfo.status, 200);
  const stillPending = await request(admin, 'owner-pets');
  const waitingPet = stillPending.result.pets.find((pet) => Number(pet.id) === Number(petId));
  assert.equal(waitingPet.review_status, 'Needs More Information');
  assert.equal(waitingPet.review_note, 'Please confirm the vaccination date.');
  const blockedGenericEdit = await request(ownerSession, 'owner-pet', {
    method: 'PUT',
    params: { id: petId },
    data: { name: petName },
  });
  assert.equal(blockedGenericEdit.status, 409);
  const infoRequestNotifications = await request(ownerSession, 'notifications');
  assert.ok(infoRequestNotifications.result.notifications.some((item) => item.title === 'More information requested' && Number(item.pet_id) === Number(petId)));
  const ownerUpdate = ownerPetResponseForm(petName, 'The vaccination was completed recently; I attached the record and a current photo.');
  const resubmitted = await request(ownerSession, 'owner-pet-response', {
    method: 'POST',
    params: { id: petId },
    form: ownerUpdate,
  });
  assert.equal(resubmitted.status, 200);
  const responseDetails = await request(ownerSession, 'owner-pet', { params: { id: petId } });
  assert.equal(responseDetails.result.pet.review_status, 'Resubmitted for Review');
  const responseHistory = responseDetails.result.history;
  assert.ok(responseHistory.some((event) => event.to_status === 'Needs More Information'));
  const responseEvent = responseHistory.find((event) => event.to_status === 'Resubmitted for Review');
  assert.equal(responseEvent.public_note, 'The vaccination was completed recently; I attached the record and a current photo.');
  assert.deepEqual(responseEvent.attachments.map((file) => file.attachment_type).sort(), ['photo','supporting_document']);
  const supportingDocument = responseEvent.attachments.find((file) => file.attachment_type === 'supporting_document');
  const privateDocument = await request(ownerSession, 'pet-submission-file', { params: { id: supportingDocument.id } });
  assert.equal(privateDocument.status, 200);
  assert.ok(privateDocument.result.byteLength > 0);
  const anonymousDocument = await request(createSession(), 'pet-submission-file', { params: { id: supportingDocument.id } });
  assert.equal(anonymousDocument.status, 401);
  const resubmittedQueue = await request(admin, 'owner-pets');
  assert.equal(resubmittedQueue.result.pets.find((pet) => Number(pet.id) === Number(petId)).review_status, 'Resubmitted for Review');
  const blockedEditDuringReview = await request(ownerSession, 'owner-pet', {
    method: 'PUT',
    params: { id: petId },
    data: { name: petName },
  });
  assert.equal(blockedEditDuringReview.status, 409);
  const responseNotifications = await request(admin, 'notifications');
  assert.ok(responseNotifications.result.notifications.some((item) => item.title === 'Pet owner submitted information' && Number(item.pet_id) === Number(petId)));
  const secondRequest = await request(admin, 'owner-pet-review', {
    method: 'POST',
    params: { id: petId },
    data: { review_status: 'Needs More Information', review_note: 'Please confirm whether the cat is microchipped.' },
  });
  assert.equal(secondRequest.status, 200);
  const secondResponse = await request(ownerSession, 'owner-pet-response', {
    method: 'POST',
    params: { id: petId },
    form: ownerPetResponseForm(petName, 'I have confirmed the microchip details.', false),
  });
  assert.equal(secondResponse.status, 200);
  const duplicate = await request(ownerSession, 'owner-pets', { method: 'POST', form: ownerPetForm(petName) });
  assert.equal(duplicate.status, 409);

  const approvedSubmission = await request(admin, 'owner-pet-review', {
    method: 'POST',
    params: { id: petId },
    data: { review_status: 'Approved', review_note: 'Approved for listing.' },
  });
  assert.equal(approvedSubmission.status, 200);
  const finalHistory = await request(ownerSession, 'owner-pet', { params: { id: petId } });
  assert.equal(finalHistory.result.pet.review_status, 'Approved');
  assert.ok(finalHistory.result.history.some((event) => event.to_status === 'Rejected') === false);
  assert.equal(finalHistory.result.history.length, 6);
  const publicPet = await request(createSession(), 'pet', { params: { id: petId } });
  assert.equal(publicPet.status, 200);
  assert.equal(publicPet.result.pet.status, 'Available');
  assert.equal(publicPet.result.pet.photos.length, 3);
  assert.equal(Object.hasOwn(publicPet.result.pet, 'submission_owner_id'), false);

  const ownApplication = await request(ownerSession, 'applications', {
    method: 'POST',
    form: applicationForm(petId),
  });
  assert.equal(ownApplication.status, 403);
  const applicantSession = createSession();
  const applicantMe = await request(applicantSession, 'me');
  applicantSession.csrf = applicantMe.result.csrf_token;
  const applicantEmail = `integration-applicant-${unique}@example.test`;
  const applicantRegistered = await request(applicantSession, 'register', {
    method: 'POST',
    data: {
      full_name: 'Integration Applicant',
      email: applicantEmail,
      password: 'Applicant@123',
      confirm_password: 'Applicant@123',
      phone: '+60 12345678',
      terms_accepted: true,
    },
  });
  assert.equal(applicantRegistered.status, 201);
  const applicantCode = verificationCodeFromLatestEmail();
  const applicantVerified = await request(applicantSession, 'email-verification', {
    method: 'POST',
    data: { email: applicantEmail, code: applicantCode },
  });
  assert.equal(applicantVerified.status, 200);
  const applicantLogin = await request(applicantSession, 'login', {
    method: 'POST',
    data: { email: applicantEmail, password: 'Applicant@123' },
  });
  assert.equal(applicantLogin.status, 200);
  applicantSession.csrf = applicantLogin.result.csrf_token;
  const adopterApplication = await request(applicantSession, 'applications', {
    method: 'POST',
    form: applicationForm(petId, { applicant_email: applicantEmail }),
  });
  assert.equal(adopterApplication.status, 201, JSON.stringify(adopterApplication.result));
  const ownerInquiries = await request(ownerSession, 'applications');
  assert.ok(ownerInquiries.result.applications.some((app) => Number(app.pet_id) === Number(petId)));
  const inquiry = ownerInquiries.result.applications.find((app) => Number(app.pet_id) === Number(petId));
  const ownerNotifications = await request(ownerSession, 'notifications');
  const ownerNotification = ownerNotifications.result.notifications.find((item) => Number(item.application_id) === Number(inquiry.id));
  assert.ok(ownerNotification);
  const adminNotifications = await request(admin, 'notifications');
  assert.ok(adminNotifications.result.notifications.some((item) => Number(item.application_id) === Number(inquiry.id)));
  const inquiryDetails = await request(ownerSession, 'application', { params: { id: inquiry.id } });
  assert.equal(inquiryDetails.status, 200);
  assert.equal(inquiryDetails.result.documents.length, 0);
  assert.equal(inquiryDetails.result.application.pet_owner_inquiry, true);
  const adminInquiryDetails = await request(admin, 'application', { params: { id: inquiry.id } });
  assert.equal(adminInquiryDetails.result.documents.length, 1);
  const ownerDocument = await request(ownerSession, 'application-document', {
    params: { id: adminInquiryDetails.result.documents[0].id },
  });
  assert.equal(ownerDocument.status, 404);
  const readNotification = await request(ownerSession, 'notifications', {
    method: 'POST',
    params: { id: ownerNotification.id },
    data: {},
  });
  assert.equal(readNotification.status, 200);
  const markedAllRead = await request(ownerSession, 'notifications', {
    method: 'POST',
    params: { all: 1 },
    data: { all: true },
  });
  assert.equal(markedAllRead.status, 200);
  const allReadNotifications = await request(ownerSession, 'notifications');
  assert.ok(allReadNotifications.result.notifications.every((item) => item.read_at));
  const ownerApprovalDenied = await request(ownerSession, 'application', {
    method: 'PUT',
    params: { id: inquiry.id },
    data: { status: 'Approved' },
  });
  assert.equal(ownerApprovalDenied.status, 403);
  const availablePetForm = new FormData();
  for (const [key, value] of Object.entries({
    name: `Unified Account Pet ${unique}`,
    type: 'Dog',
    breed: 'Integration mix',
    age_months: '12',
    gender: 'Male',
    size: 'Medium',
    color: 'Brown',
    description: 'A friendly dog looking for a loving home.',
    health_info: 'Healthy.',
    status: 'Available',
  })) availablePetForm.set(key, value);
  const availablePet = await request(globalThis.integration.staff, 'pets', { method: 'POST', form: availablePetForm });
  assert.equal(availablePet.status, 201, JSON.stringify(availablePet.result));
  globalThis.integration.unifiedAccountPetId = availablePet.result.id;
  const sameAccountAdoption = await request(ownerSession, 'applications', {
    method: 'POST',
    form: applicationForm(globalThis.integration.unifiedAccountPetId),
  });
  assert.equal(sameAccountAdoption.status, 201, JSON.stringify(sameAccountAdoption.result));
  const allUserApplications = await request(ownerSession, 'applications');
  assert.ok(allUserApplications.result.applications.some((app) => app.is_owner_inquiry && Number(app.pet_id) === Number(petId)));
  assert.ok(allUserApplications.result.applications.some((app) => !app.is_owner_inquiry && Number(app.pet_id) === Number(globalThis.integration.unifiedAccountPetId)));
  const adopted = await request(admin, 'application', {
    method: 'PUT',
    params: { id: inquiry.id },
    data: { status: 'Approved', staff_remarks: 'Approved in owner rehoming integration test.' },
  });
  assert.equal(adopted.status, 200);

  const rejectedName = `Rejected Pet ${unique}`;
  const rejectedPet = await request(ownerSession, 'owner-pets', { method: 'POST', form: ownerPetForm(rejectedName) });
  assert.equal(rejectedPet.status, 201);
  globalThis.integration.rejectedPetId = rejectedPet.result.id;
  const rejection = await request(admin, 'owner-pet-review', {
    method: 'POST',
    params: { id: rejectedPet.result.id },
    data: { review_status: 'Rejected', review_note: 'Please provide proof of ownership before resubmitting.' },
  });
  assert.equal(rejection.status, 200);
  const rejectionNotifications = await request(ownerSession, 'notifications');
  assert.ok(rejectionNotifications.result.notifications.some((item) =>
    Number(item.pet_id) === Number(rejectedPet.result.id) && item.title === 'Pet submission rejected' &&
    item.message.includes('Please provide proof of ownership before resubmitting.')));
});

test('cleanup integration records and session logout', async () => {
  const { publicSession: adopter, staff, petId, ownerPetId, rejectedPetId } = globalThis.integration;

  const deleted = await request(staff, 'pet', {
    method: 'DELETE',
    params: { id: petId },
  });
  assert.equal(deleted.status, 200);
  const deletedOwnerPet = await request(staff, 'pet', {
    method: 'DELETE',
    params: { id: ownerPetId },
  });
  assert.equal(deletedOwnerPet.status, 200);
  const deletedRejectedPet = await request(staff, 'pet', {
    method: 'DELETE',
    params: { id: rejectedPetId },
  });
  assert.equal(deletedRejectedPet.status, 200);

  const missing = await request(adopter, 'pet', { params: { id: petId } });
  assert.equal(missing.status, 404);

  const logout = await request(adopter, 'logout', {
    method: 'POST',
    data: {},
  });
  assert.equal(logout.status, 200);

  adopter.csrf = '';
  const me = await request(adopter, 'me');
  assert.equal(me.status, 200);
  assert.equal(me.result.user, null);
});
