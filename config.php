<?php
// Edit these values to match your local PostgreSQL setup.
$databaseUrl = getenv('DATABASE_URL');
$databaseUrlParts = $databaseUrl === false || $databaseUrl === ''
    ? []
    : parse_url($databaseUrl);

if (!is_array($databaseUrlParts)) {
    throw new RuntimeException('DATABASE_URL is invalid.');
}

$databaseName = isset($databaseUrlParts['path'])
    ? rawurldecode(ltrim($databaseUrlParts['path'], '/'))
    : 'pet_adoption';

return [
    'db' => [
        'host' => getenv('DB_HOST') ?: ($databaseUrlParts['host'] ?? 'localhost'),
        'port' => getenv('DB_PORT') ?: (string)($databaseUrlParts['port'] ?? 5432),
        'name' => getenv('DB_NAME') ?: $databaseName,
        'user' => getenv('DB_USER') ?: (isset($databaseUrlParts['user'])
            ? rawurldecode($databaseUrlParts['user'])
            : 'postgres'),
        'pass' => getenv('DB_PASS') ?: (isset($databaseUrlParts['pass'])
            ? rawurldecode($databaseUrlParts['pass'])
            : 'root'),
        'sslmode' => getenv('DB_SSLMODE') ?: ($databaseUrl ? 'require' : 'prefer'),
    ],
    // Origin of the React dev server (Vite default). Change if different.
    'frontend_origin' => getenv('FRONTEND_ORIGIN') ?: 'http://localhost:5173',
    'upload_dir'      => __DIR__ . '/uploads/pets/',
    'upload_max_bytes'=> 2 * 1024 * 1024, // 2 MB
    'adoption_document_dir' => getenv('ADOPTION_DOCUMENT_DIR')
        ?: dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'pet-adoption-private-documents',
    'mail' => [
        'host' => getenv('MAIL_HOST') ?: 'smtp.gmail.com',
        'port' => (int)(getenv('MAIL_PORT') ?: 587),
        'username' => getenv('MAIL_USERNAME') ?: '',
        'password' => getenv('MAIL_PASSWORD') ?: '',
        'encryption' => strtolower(getenv('MAIL_ENCRYPTION') ?: 'tls'),
        'from_address' => getenv('MAIL_FROM_ADDRESS') ?: '',
        'from_name' => getenv('MAIL_FROM_NAME') ?: 'Happy Tails Pet Adoption System',
    ],
];
