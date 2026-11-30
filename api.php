<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

$action = (string)($_GET['action'] ?? '');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$data = body();

function require_method(string ...$methods): void {
    if (!in_array($_SERVER['REQUEST_METHOD'] ?? '', $methods, true)) {
        respond(['error' => 'Method not allowed.'], 405);
    }
}

function required_text(array $data, string $key, int $max, string $label): string {
    $value = clean(isset($data[$key]) ? (string)$data[$key] : '');
    if ($value === '' || mb_strlen($value) > $max) {
        respond(['error' => "$label is required and must be at most $max characters."], 422);
    }
    return $value;
}

function valid_id($value): int {
    $id = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) respond(['error' => 'A valid record ID is required.'], 422);
    return (int)$id;
}

function valid_date(string $value): bool {
    $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
    return $date !== false && $date->format('Y-m-d') === $value;
}

function analytics_request_filters(): array {
    $period = $_GET['period'] ?? 'last_30_days';
    if (!is_string($period) || !in_array($period, [
        'today','yesterday','last_7_days','last_30_days','this_month','last_month','this_year','custom',
    ], true)) {
        respond(['error' => 'Choose a valid analytics date range.'], 422);
    }

    $today = new DateTimeImmutable('today');
    switch ($period) {
        case 'today':
            $from = $today;
            $to = $today;
            break;
        case 'yesterday':
            $from = $today->modify('-1 day');
            $to = $from;
            break;
        case 'last_7_days':
            $from = $today->modify('-6 days');
            $to = $today;
            break;
        case 'last_30_days':
            $from = $today->modify('-29 days');
            $to = $today;
            break;
        case 'this_month':
            $from = $today->modify('first day of this month');
            $to = $today;
            break;
        case 'last_month':
            $from = $today->modify('first day of last month');
            $to = $today->modify('last day of last month');
            break;
        case 'this_year':
            $from = $today->setDate((int)$today->format('Y'), 1, 1);
            $to = $today;
            break;
        default:
            $fromValue = $_GET['from'] ?? '';
            $toValue = $_GET['to'] ?? '';
            if (!is_string($fromValue) || !is_string($toValue) ||
                !valid_date($fromValue) || !valid_date($toValue)) {
                respond(['error' => 'Enter valid start and end dates for the custom range.'], 422);
            }
            $from = new DateTimeImmutable($fromValue);
            $to = new DateTimeImmutable($toValue);
            break;
    }
    if ($from > $to) respond(['error' => 'The analytics start date must be on or before the end date.'], 422);
    $days = (int)$from->diff($to)->days + 1;
    if ($days > 3660) respond(['error' => 'Choose a date range of 10 years or less.'], 422);
    $previousTo = $from->modify('-1 day');
    $previousFrom = $previousTo->modify('-' . ($days - 1) . ' days');

    $filters = [
        'period' => $period,
        'from' => $from->format('Y-m-d'),
        'to' => $to->format('Y-m-d'),
        'previous_from' => $previousFrom->format('Y-m-d'),
        'previous_to' => $previousTo->format('Y-m-d'),
        'days' => $days,
        'grain' => $days <= 90 ? 'day' : 'month',
        'pet_type' => '',
        'pet_status' => '',
        'review_status' => '',
        'application_status' => '',
        'admin_id' => null,
    ];
    $allowedFilters = [
        'pet_type' => ['Dog','Cat','Rabbit','Bird','Other'],
        'pet_status' => ['Available','Pending Adoption','Adopted'],
        'review_status' => ['Pending','Needs More Information','Resubmitted for Review','Approved','Rejected'],
        'application_status' => ['Pending','Under Review','For Interview','Approved','Rejected','Completed'],
    ];
    foreach ($allowedFilters as $key => $allowedValues) {
        $value = $_GET[$key] ?? '';
        if (!is_string($value)) respond(['error' => 'Analytics filters must be plain text.'], 422);
        $value = clean($value);
        if ($value !== '' && !in_array($value, $allowedValues, true)) {
            respond(['error' => 'Choose a valid analytics filter.'], 422);
        }
        $filters[$key] = $value;
    }
    $adminId = $_GET['admin_id'] ?? '';
    if (!is_string($adminId)) respond(['error' => 'Choose a valid administrator filter.'], 422);
    if ($adminId !== '') $filters['admin_id'] = valid_id($adminId);
    return $filters;
}

function branch_id_from(array $source, array $user, bool $required = true): ?int {
    if (($user['role'] ?? '') !== 'admin') {
        assert_branch_access($user, isset($user['branch_id']) ? (int)$user['branch_id'] : null);
        return (int)$user['branch_id'];
    }
    $value = $source['branch_id'] ?? null;
    if ($value === null || $value === '') {
        if ($required) respond(['error' => 'Choose a branch for this record.'], 422);
        return null;
    }
    $id = valid_id($value);
    $stmt = db()->prepare('SELECT is_active FROM branches WHERE id=?');
    $stmt->execute([$id]);
    if (!bool_value($stmt->fetchColumn())) {
        respond(['error' => 'Choose an active branch.'], 422);
    }
    return $id;
}

function default_active_branch_id(): int {
    $branchId = db()->query('SELECT id FROM branches WHERE is_active=TRUE ORDER BY id LIMIT 1')->fetchColumn();
    if (!$branchId) respond(['error' => 'No active branch is available. Please contact the shelter.'], 503);
    return (int)$branchId;
}

function branch_location_values(array $source): array {
    $latitudeValue = $source['latitude'] ?? null;
    $longitudeValue = $source['longitude'] ?? null;
    if (!is_scalar($latitudeValue) || !is_scalar($longitudeValue) ||
        !is_numeric($latitudeValue) || !is_numeric($longitudeValue)) {
        respond(['error' => 'Choose a location on the map before saving the branch.'], 422);
    }
    $latitude = (float)$latitudeValue;
    $longitude = (float)$longitudeValue;
    if (!is_finite($latitude) || $latitude < -90 || $latitude > 90 ||
        !is_finite($longitude) || $longitude < -180 || $longitude > 180) {
        respond(['error' => 'The selected map coordinates are invalid.'], 422);
    }
    $mapAddress = required_text($source, 'map_address', 500, 'Selected map address');
    $placeId = $source['place_id'] ?? '';
    if (!is_string($placeId) || mb_strlen($placeId) > 200) {
        respond(['error' => 'The selected map location reference is invalid.'], 422);
    }
    return [$latitude, $longitude, $mapAddress, $placeId === '' ? null : $placeId];
}

function assert_application_branch_access(array $user, int $applicationId): array {
    $stmt = db()->prepare('SELECT branch_id FROM adoption_applications WHERE id=?');
    $stmt->execute([$applicationId]);
    $branchId = $stmt->fetchColumn();
    if ($branchId === false) respond(['error' => 'Application not found.'], 404);
    if (is_staff_user($user)) assert_branch_access($user, $branchId === null ? null : (int)$branchId);
    return ['branch_id' => $branchId === null ? null : (int)$branchId];
}

function analytics_date_clause(string $column): string {
    return "$column >= CAST(? AS DATE) AND $column < CAST(? AS DATE) + INTERVAL '1 day'";
}

function analytics_pet_scope(string $alias, array $filters, string $from, string $to): array {
    $where = ["$alias.deleted_at IS NULL", analytics_date_clause("$alias.created_at")];
    $params = [$from, $to];
    foreach ([
        'pet_type' => "$alias.type",
        'pet_status' => "$alias.status",
        'review_status' => "$alias.review_status",
    ] as $key => $column) {
        if ($filters[$key] !== '') {
            $where[] = "$column=?";
            $params[] = $filters[$key];
        }
    }
    if ($filters['admin_id'] !== null) {
        $where[] = "$alias.reviewed_by=?";
        $params[] = $filters['admin_id'];
    }
    return [$where, $params];
}

function analytics_application_scope(
    string $applicationAlias,
    string $petAlias,
    array $filters,
    string $from,
    string $to
): array {
    $where = [analytics_date_clause("$applicationAlias.created_at")];
    $params = [$from, $to];
    if ($filters['application_status'] !== '') {
        $where[] = "$applicationAlias.status=?";
        $params[] = $filters['application_status'];
    }
    if ($filters['pet_type'] !== '') {
        $where[] = "$petAlias.type=?";
        $params[] = $filters['pet_type'];
    }
    if ($filters['pet_status'] !== '') {
        $where[] = "$petAlias.status=?";
        $params[] = $filters['pet_status'];
    }
    if ($filters['review_status'] !== '') {
        $where[] = "$petAlias.review_status=?";
        $params[] = $filters['review_status'];
    }
    if ($filters['admin_id'] !== null) {
        $where[] = "$applicationAlias.reviewed_by=?";
        $params[] = $filters['admin_id'];
    }
    return [$where, $params];
}

function analytics_data(PDO $pdo, array $filters): array {
    $fetchAll = static function (string $sql, array $params = []) use ($pdo): array {
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    };
    $fetchOne = static function (string $sql, array $params = []) use ($pdo): array {
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetch() ?: [];
    };
    $metricForRange = static function (string $from, string $to) use ($fetchOne, $filters): array {
        [$petWhere, $petParams] = analytics_pet_scope('p', $filters, $from, $to);
        [$applicationWhere, $applicationParams] = analytics_application_scope('a', 'p', $filters, $from, $to);
        $users = $fetchOne(
            'SELECT COUNT(*) AS registered_users,
                    COUNT(*) FILTER (WHERE is_verified) AS verified_users,
                    COUNT(*) FILTER (WHERE NOT is_verified) AS unverified_users,
                    COUNT(*) FILTER (WHERE is_active) AS active_users,
                    COUNT(*) FILTER (WHERE NOT is_active) AS inactive_users
             FROM users WHERE ' . analytics_date_clause('created_at'),
            [$from, $to]
        );
        $pets = $fetchOne(
            'SELECT COUNT(*) AS total_pets,
                    COUNT(*) FILTER (WHERE submission_owner_id IS NOT NULL) AS rehoming_submissions,
                    COUNT(*) FILTER (WHERE status=\'Available\' AND review_status=\'Approved\') AS available_pets,
                    COUNT(*) FILTER (WHERE status=\'Adopted\') AS adopted_pets,
                    COUNT(*) FILTER (WHERE submission_owner_id IS NOT NULL AND review_status IN (\'Pending\',\'Resubmitted for Review\')) AS pending_submissions,
                    COUNT(*) FILTER (WHERE submission_owner_id IS NOT NULL AND review_status=\'Needs More Information\') AS needs_information_submissions,
                    COUNT(*) FILTER (WHERE submission_owner_id IS NOT NULL AND review_status=\'Approved\') AS approved_submissions,
                    COUNT(*) FILTER (WHERE submission_owner_id IS NOT NULL AND review_status=\'Rejected\') AS rejected_submissions
             FROM pets p WHERE ' . implode(' AND ', $petWhere),
            $petParams
        );
        $applications = $fetchOne(
            'SELECT COUNT(*) AS total_applications,
                    COUNT(*) FILTER (WHERE a.status<>\'Rejected\') AS eligible_applications,
                    COUNT(*) FILTER (WHERE a.status=\'Pending\') AS pending_applications,
                    COUNT(*) FILTER (WHERE a.status=\'Under Review\') AS under_review_applications,
                    COUNT(*) FILTER (WHERE a.status=\'For Interview\') AS interview_applications,
                    COUNT(*) FILTER (WHERE a.status=\'Approved\') AS approved_applications,
                    COUNT(*) FILTER (WHERE a.status=\'Rejected\') AS rejected_applications,
                    COUNT(*) FILTER (WHERE a.status=\'Completed\') AS completed_applications
             FROM adoption_applications a JOIN pets p ON p.id=a.pet_id
             WHERE ' . implode(' AND ', $applicationWhere),
            $applicationParams
        );
        $adoptions = $fetchOne(
            'SELECT COUNT(DISTINCT h.pet_id) AS recorded_adoptions,
                    COUNT(DISTINCT h.pet_id) FILTER (WHERE p.submission_owner_id IS NOT NULL) AS successfully_rehomed_pets
             FROM adoption_history h
             JOIN pets p ON p.id=h.pet_id
             JOIN adoption_applications a ON a.id=h.application_id
             WHERE ' . analytics_date_clause('h.adoption_date') .
                ($filters['pet_type'] !== '' ? ' AND p.type=?' : '') .
                ($filters['pet_status'] !== '' ? ' AND p.status=?' : '') .
                ($filters['review_status'] !== '' ? ' AND p.review_status=?' : '') .
                ($filters['application_status'] !== '' ? ' AND a.status=?' : '') .
                ($filters['admin_id'] !== null ? ' AND h.approved_by=?' : ''),
            array_merge(
                [$from, $to],
                $filters['pet_type'] !== '' ? [$filters['pet_type']] : [],
                $filters['pet_status'] !== '' ? [$filters['pet_status']] : [],
                $filters['review_status'] !== '' ? [$filters['review_status']] : [],
                $filters['application_status'] !== '' ? [$filters['application_status']] : [],
                $filters['admin_id'] !== null ? [$filters['admin_id']] : []
            )
        );
        $rehomingCohort = $fetchOne(
            'SELECT COUNT(DISTINCT h.pet_id)::int AS successful_rehomings_from_period_submissions
             FROM pets p JOIN adoption_history h ON h.pet_id=p.id
             WHERE p.submission_owner_id IS NOT NULL AND p.review_status=\'Approved\'
               AND ' . implode(' AND ', $petWhere),
            $petParams
        );
        $metrics = array_merge($users, $pets, $applications, $adoptions, $rehomingCohort);
        foreach ($metrics as &$value) $value = (int)$value;
        unset($value);
        return $metrics;
    };

    $current = $metricForRange($filters['from'], $filters['to']);
    $previous = $metricForRange($filters['previous_from'], $filters['previous_to']);
    $changeKeys = [
        'registered_users','verified_users','unverified_users','active_users','inactive_users',
        'total_pets','rehoming_submissions','available_pets','adopted_pets','pending_submissions',
        'needs_information_submissions','approved_submissions','rejected_submissions',
        'total_applications','pending_applications','under_review_applications','interview_applications',
        'approved_applications','rejected_applications','completed_applications',
        'recorded_adoptions','successfully_rehomed_pets',
    ];
    $changes = [];
    foreach ($changeKeys as $key) {
        $old = $previous[$key];
        $changes[$key] = $old === 0 ? ($current[$key] === 0 ? 0 : null) : round((($current[$key] - $old) / $old) * 100, 1);
    }
    $allTime = $fetchOne(
        'SELECT
            (SELECT COUNT(*) FROM users) AS registered_users,
            (SELECT COUNT(*) FROM users WHERE is_verified) AS verified_users,
            (SELECT COUNT(*) FROM users WHERE NOT is_verified) AS unverified_users,
            (SELECT COUNT(*) FROM users WHERE is_active) AS active_users,
            (SELECT COUNT(*) FROM users WHERE NOT is_active) AS inactive_users,
            (SELECT COUNT(*) FROM pets WHERE deleted_at IS NULL) AS total_pets,
            (SELECT COUNT(*) FROM pets WHERE deleted_at IS NULL AND submission_owner_id IS NOT NULL) AS rehoming_submissions,
            (SELECT COUNT(*) FROM pets WHERE deleted_at IS NULL AND status=\'Available\' AND review_status=\'Approved\') AS available_pets,
            (SELECT COUNT(*) FROM pets WHERE deleted_at IS NULL AND submission_owner_id IS NOT NULL AND review_status IN (\'Pending\',\'Resubmitted for Review\')) AS pending_submissions,
            (SELECT COUNT(*) FROM pets WHERE deleted_at IS NULL AND submission_owner_id IS NOT NULL AND review_status=\'Needs More Information\') AS needs_information_submissions,
            (SELECT COUNT(*) FROM pets WHERE deleted_at IS NULL AND submission_owner_id IS NOT NULL AND review_status=\'Approved\') AS approved_submissions,
            (SELECT COUNT(*) FROM pets WHERE deleted_at IS NULL AND submission_owner_id IS NOT NULL AND review_status=\'Rejected\') AS rejected_submissions,
            (SELECT COUNT(*) FROM adoption_applications) AS total_applications,
            (SELECT COUNT(*) FROM adoption_applications WHERE status=\'Pending\') AS pending_applications,
            (SELECT COUNT(*) FROM adoption_applications WHERE status=\'Under Review\') AS under_review_applications,
            (SELECT COUNT(*) FROM adoption_applications WHERE status=\'For Interview\') AS interview_applications,
            (SELECT COUNT(*) FROM adoption_applications WHERE status=\'Approved\') AS approved_applications,
            (SELECT COUNT(*) FROM adoption_applications WHERE status=\'Rejected\') AS rejected_applications,
            (SELECT COUNT(*) FROM adoption_applications WHERE status=\'Completed\') AS completed_applications,
            (SELECT COUNT(DISTINCT pet_id) FROM adoption_history) AS recorded_adoptions,
            (SELECT COUNT(DISTINCT h.pet_id) FROM adoption_history h JOIN pets p ON p.id=h.pet_id WHERE p.submission_owner_id IS NOT NULL) AS successfully_rehomed_pets'
    );
    foreach ($allTime as &$value) $value = (int)$value;
    unset($value);
    $reviewers = $fetchAll(
        'SELECT id,full_name,role FROM users WHERE role IN (\'admin\',\'staff\',\'investigator\') ORDER BY role,full_name'
    );

    [$petWhere, $petParams] = analytics_pet_scope('p', $filters, $filters['from'], $filters['to']);
    [$applicationWhere, $applicationParams] = analytics_application_scope('a', 'p', $filters, $filters['from'], $filters['to']);
    $usersByVerification = $fetchAll(
        'SELECT CASE WHEN is_verified THEN \'Verified\' ELSE \'Unverified\' END AS label, COUNT(*)::int AS count
         FROM users WHERE ' . analytics_date_clause('created_at') . ' GROUP BY is_verified ORDER BY is_verified DESC',
        [$filters['from'], $filters['to']]
    );
    $usersByRole = $fetchAll(
        'SELECT role AS label, COUNT(*)::int AS count FROM users
         WHERE ' . analytics_date_clause('created_at') . ' GROUP BY role ORDER BY role',
        [$filters['from'], $filters['to']]
    );
    $userActivity = $fetchAll(
        'SELECT u.id,u.full_name,u.role,COUNT(l.id)::int AS actions
         FROM activity_logs l JOIN users u ON u.id=l.user_id
         WHERE ' . analytics_date_clause('l.created_at') .
             ($filters['admin_id'] !== null ? ' AND u.id=?' : '') . '
         GROUP BY u.id,u.full_name,u.role ORDER BY actions DESC,u.full_name LIMIT 10',
        array_merge([$filters['from'], $filters['to']], $filters['admin_id'] !== null ? [$filters['admin_id']] : [])
    );
    $participation = $fetchOne(
        'WITH user_activity AS (
            SELECT u.id,
                EXISTS (SELECT 1 FROM pets p WHERE p.submission_owner_id=u.id AND ' . analytics_date_clause('p.created_at') . ') AS listed_pet,
                EXISTS (SELECT 1 FROM adoption_applications a WHERE a.adopter_id=u.id AND ' . analytics_date_clause('a.created_at') . ') AS applied
            FROM users u
         )
         SELECT COUNT(*) FILTER (WHERE listed_pet)::int AS users_submitting_pets,
                COUNT(*) FILTER (WHERE applied)::int AS users_applying,
                COUNT(*) FILTER (WHERE listed_pet AND applied)::int AS users_doing_both
         FROM user_activity',
        [$filters['from'], $filters['to'], $filters['from'], $filters['to']]
    );

    $petsByType = $fetchAll(
        'SELECT p.type AS label,COUNT(*)::int AS count FROM pets p
         WHERE ' . implode(' AND ', $petWhere) . ' GROUP BY p.type ORDER BY count DESC,p.type',
        $petParams
    );
    $petsByStatus = $fetchAll(
        'SELECT p.status AS label,COUNT(*)::int AS count FROM pets p
         WHERE ' . implode(' AND ', $petWhere) . ' GROUP BY p.status ORDER BY p.status',
        $petParams
    );
    $petsByGender = $fetchAll(
        'SELECT p.gender AS label,COUNT(*)::int AS count FROM pets p
         WHERE ' . implode(' AND ', $petWhere) . ' GROUP BY p.gender ORDER BY p.gender',
        $petParams
    );
    $petsByAge = $fetchAll(
        'SELECT CASE WHEN p.age_months < 6 THEN \'0-5 months\'
                     WHEN p.age_months < 12 THEN \'6-11 months\'
                     WHEN p.age_months < 48 THEN \'1-3 years\'
                     WHEN p.age_months < 96 THEN \'4-7 years\'
                     ELSE \'8+ years\' END AS label,COUNT(*)::int AS count
         FROM pets p WHERE ' . implode(' AND ', $petWhere) . ' GROUP BY 1 ORDER BY MIN(p.age_months)',
        $petParams
    );
    $vaccination = $fetchAll(
        'SELECT p.vaccination_status AS label,COUNT(*)::int AS count FROM pets p
         WHERE ' . implode(' AND ', $petWhere) . ' GROUP BY p.vaccination_status ORDER BY p.vaccination_status',
        $petParams
    );
    $healthNotes = $fetchAll(
        'SELECT CASE WHEN NULLIF(BTRIM(p.health_info),\'\') IS NULL THEN \'Not recorded\' ELSE \'Recorded\' END AS label,
                COUNT(*)::int AS count
         FROM pets p WHERE ' . implode(' AND ', $petWhere) . ' GROUP BY 1 ORDER BY 1',
        $petParams
    );
    $applicationsByStatus = $fetchAll(
        'SELECT a.status AS label,COUNT(*)::int AS count
         FROM adoption_applications a JOIN pets p ON p.id=a.pet_id
         WHERE ' . implode(' AND ', $applicationWhere) . ' GROUP BY a.status ORDER BY a.status',
        $applicationParams
    );
    $adoptedByType = $fetchAll(
        'SELECT p.type AS label,COUNT(DISTINCT h.pet_id)::int AS count
         FROM adoption_history h JOIN pets p ON p.id=h.pet_id
         JOIN adoption_applications a ON a.id=h.application_id
         WHERE ' . analytics_date_clause('h.adoption_date') .
             ($filters['pet_type'] !== '' ? ' AND p.type=?' : '') .
             ($filters['pet_status'] !== '' ? ' AND p.status=?' : '') .
             ($filters['review_status'] !== '' ? ' AND p.review_status=?' : '') .
             ($filters['application_status'] !== '' ? ' AND a.status=?' : '') .
             ($filters['admin_id'] !== null ? ' AND h.approved_by=?' : '') . '
         GROUP BY p.type ORDER BY count DESC,p.type',
        array_merge(
            [$filters['from'], $filters['to']],
            $filters['pet_type'] !== '' ? [$filters['pet_type']] : [],
            $filters['pet_status'] !== '' ? [$filters['pet_status']] : [],
            $filters['review_status'] !== '' ? [$filters['review_status']] : [],
            $filters['application_status'] !== '' ? [$filters['application_status']] : [],
            $filters['admin_id'] !== null ? [$filters['admin_id']] : []
        )
    );

    $rehomingStatuses = $fetchAll(
        'SELECT p.review_status AS label,COUNT(*)::int AS count FROM pets p
         WHERE p.submission_owner_id IS NOT NULL AND ' . implode(' AND ', $petWhere) . '
         GROUP BY p.review_status ORDER BY p.review_status',
        $petParams
    );
    $historyWhere = [analytics_date_clause('h.created_at'), 'p.submission_owner_id IS NOT NULL'];
    $historyParams = [$filters['from'], $filters['to']];
    foreach ([
    'pet_type' => 'p.type',
    'pet_status' => 'p.status',
    'review_status' => 'p.review_status',
    ] as $key => $column) {
    if ($filters[$key] !== '') {
        $historyWhere[] = "$column=?";
        $historyParams[] = $filters[$key];
    }
    }
    if ($filters['admin_id'] !== null) {
    $historyWhere[] = 'h.changed_by=?';
    $historyParams[] = $filters['admin_id'];
    }
    $reviewEvents = $fetchOne(
        'SELECT COUNT(*) FILTER (WHERE h.to_status=\'Needs More Information\') AS information_requests,
                COUNT(*) FILTER (WHERE h.to_status=\'Resubmitted for Review\') AS owner_responses
         FROM pet_submission_history h JOIN pets p ON p.id=h.pet_id
         WHERE ' . implode(' AND ', $historyWhere),
        $historyParams
    );
    foreach ($reviewEvents as &$value) $value = (int)$value;
    unset($value);
    $repeatedRequests = (int)($fetchOne(
        'SELECT COALESCE(SUM(request_count-1),0)::int AS repeated_requests
         FROM (
            SELECT h.pet_id,COUNT(*) AS request_count
            FROM pet_submission_history h JOIN pets p ON p.id=h.pet_id
            WHERE ' . implode(' AND ', $historyWhere) . ' AND h.to_status=\'Needs More Information\'
            GROUP BY h.pet_id HAVING COUNT(*) > 1
         ) repeated',
        $historyParams
    )['repeated_requests'] ?? 0);
    $reviewHours = $fetchOne(
        'SELECT ROUND(AVG(EXTRACT(EPOCH FROM (first_review.reviewed_at-p.created_at))/3600)::numeric,1) AS average_review_hours
         FROM pets p
         JOIN LATERAL (
            SELECT MIN(h.created_at) AS reviewed_at FROM pet_submission_history h
            WHERE h.pet_id=p.id AND h.changed_by IS NOT NULL
              AND h.to_status IN (\'Approved\',\'Rejected\',\'Needs More Information\')
              ' . ($filters['admin_id'] !== null ? ' AND h.changed_by=?' : '') . '
         ) first_review ON first_review.reviewed_at IS NOT NULL
         WHERE p.submission_owner_id IS NOT NULL AND ' . implode(' AND ', $petWhere),
        array_merge($filters['admin_id'] !== null ? [$filters['admin_id']] : [], $petParams)
    );
    $ownerResponseHours = $fetchOne(
        'SELECT ROUND(AVG(EXTRACT(EPOCH FROM (response.created_at-response.requested_at))/3600)::numeric,1) AS average_owner_response_hours
         FROM (
            SELECT h.pet_id,h.created_at,
                   (SELECT MAX(request.created_at) FROM pet_submission_history request
                    WHERE request.pet_id=h.pet_id AND request.to_status=\'Needs More Information\'
                      AND request.created_at<h.created_at) AS requested_at
            FROM pet_submission_history h JOIN pets p ON p.id=h.pet_id
            WHERE ' . implode(' AND ', $historyWhere) . ' AND h.to_status=\'Resubmitted for Review\'
         ) response WHERE response.requested_at IS NOT NULL',
        $historyParams
    );

    $notificationSummary = $fetchOne(
        'SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE read_at IS NOT NULL)::int AS read,
                COUNT(*) FILTER (WHERE read_at IS NULL)::int AS unread
         FROM notifications n WHERE ' . analytics_date_clause('n.created_at'),
        [$filters['from'], $filters['to']]
    );
    $notificationsByType = $fetchAll(
        'SELECT event_type AS label,COUNT(*)::int AS count,
                COUNT(*) FILTER (WHERE read_at IS NOT NULL)::int AS read,
                COUNT(*) FILTER (WHERE read_at IS NULL)::int AS unread
         FROM notifications n WHERE ' . analytics_date_clause('n.created_at') . '
         GROUP BY event_type ORDER BY count DESC,event_type',
        [$filters['from'], $filters['to']]
    );
    $verificationSummary = $fetchOne(
        'SELECT COUNT(*)::int AS codes_sent,
                COUNT(*) FILTER (WHERE verified_at IS NOT NULL)::int AS successful_verifications,
                COALESCE(SUM(attempts),0)::int AS failed_attempts
         FROM email_verifications ev WHERE ' . analytics_date_clause('ev.created_at'),
        [$filters['from'], $filters['to']]
    );

    $applicationReviewWhere = [analytics_date_clause('h.created_at'), 'h.changed_by IS NOT NULL',
        'h.from_status IS DISTINCT FROM h.to_status',
        'h.to_status IN (\'Under Review\',\'For Interview\',\'Approved\',\'Rejected\',\'Completed\')'];
    $applicationReviewParams = [$filters['from'], $filters['to']];
    foreach ([
        'pet_type' => 'p.type',
        'pet_status' => 'p.status',
        'review_status' => 'p.review_status',
        'application_status' => 'a.status',
    ] as $key => $column) {
        if ($filters[$key] !== '') {
            $applicationReviewWhere[] = "$column=?";
            $applicationReviewParams[] = $filters[$key];
        }
    }
    if ($filters['admin_id'] !== null) {
        $applicationReviewWhere[] = 'h.changed_by=?';
        $applicationReviewParams[] = $filters['admin_id'];
    }
    $applicationReviewStats = $fetchOne(
        'WITH first_review AS (
            SELECT a.id,a.created_at,MIN(h.created_at) AS reviewed_at
            FROM adoption_status_history h
            JOIN adoption_applications a ON a.id=h.application_id
            JOIN pets p ON p.id=a.pet_id
            WHERE ' . implode(' AND ', $applicationReviewWhere) . '
            GROUP BY a.id,a.created_at
         )
         SELECT ROUND(AVG(EXTRACT(EPOCH FROM (reviewed_at-created_at))/3600)::numeric,1) AS average_application_review_hours
         FROM first_review',
        $applicationReviewParams
    );
    $adoptionDuration = $fetchOne(
        'SELECT ROUND(AVG(h.adoption_date-a.created_at::date)::numeric,1) AS average_days_to_adoption
         FROM adoption_history h JOIN adoption_applications a ON a.id=h.application_id
         JOIN pets p ON p.id=h.pet_id
         WHERE ' . analytics_date_clause('h.adoption_date') .
             ($filters['pet_type'] !== '' ? ' AND p.type=?' : '') .
             ($filters['pet_status'] !== '' ? ' AND p.status=?' : '') .
             ($filters['review_status'] !== '' ? ' AND p.review_status=?' : '') .
             ($filters['application_status'] !== '' ? ' AND a.status=?' : '') .
             ($filters['admin_id'] !== null ? ' AND h.approved_by=?' : ''),
        array_merge(
            [$filters['from'], $filters['to']],
            $filters['pet_type'] !== '' ? [$filters['pet_type']] : [],
            $filters['pet_status'] !== '' ? [$filters['pet_status']] : [],
            $filters['review_status'] !== '' ? [$filters['review_status']] : [],
            $filters['application_status'] !== '' ? [$filters['application_status']] : [],
            $filters['admin_id'] !== null ? [$filters['admin_id']] : []
        )
    );

    $petReviewWhere = [
        analytics_date_clause('h.created_at'),
        'u.role IN (\'admin\',\'staff\',\'investigator\')',
        'h.to_status IN (\'Approved\',\'Rejected\',\'Needs More Information\')',
    ];
    $petReviewParams = [$filters['from'], $filters['to']];
    foreach ([
        'pet_type' => 'p.type',
        'pet_status' => 'p.status',
        'review_status' => 'p.review_status',
    ] as $key => $column) {
        if ($filters[$key] !== '') {
            $petReviewWhere[] = "$column=?";
            $petReviewParams[] = $filters[$key];
        }
    }
    $applicationReviewWhereForPerformance = [
        analytics_date_clause('h.created_at'),
        'u.role IN (\'admin\',\'staff\',\'investigator\')',
        'h.from_status IS DISTINCT FROM h.to_status',
        'h.to_status IN (\'Under Review\',\'For Interview\',\'Approved\',\'Rejected\',\'Completed\')',
    ];
    $applicationReviewParamsForPerformance = [$filters['from'], $filters['to']];
    foreach ([
        'pet_type' => 'p.type',
        'pet_status' => 'p.status',
        'review_status' => 'p.review_status',
        'application_status' => 'a.status',
    ] as $key => $column) {
        if ($filters[$key] !== '') {
            $applicationReviewWhereForPerformance[] = "$column=?";
            $applicationReviewParamsForPerformance[] = $filters[$key];
        }
    }
    $adminPerformance = $fetchAll(
        'WITH log_counts AS (
            SELECT user_id,COUNT(*)::int AS actions FROM activity_logs
            WHERE ' . analytics_date_clause('created_at') . ' GROUP BY user_id
         ), pet_reviews AS (
            SELECT h.changed_by AS user_id,
                   COUNT(*)::int AS reviews,
                   COUNT(*) FILTER (WHERE h.to_status=\'Approved\')::int AS approved,
                   COUNT(*) FILTER (WHERE h.to_status=\'Rejected\')::int AS rejected,
                   COUNT(*) FILTER (WHERE h.to_status=\'Needs More Information\')::int AS information_requests
            FROM pet_submission_history h JOIN users u ON u.id=h.changed_by
            JOIN pets p ON p.id=h.pet_id
            WHERE ' . implode(' AND ', $petReviewWhere) . '
            GROUP BY h.changed_by
         ), application_reviews AS (
            SELECT h.changed_by AS user_id,COUNT(*)::int AS reviews
            FROM adoption_status_history h JOIN users u ON u.id=h.changed_by
            JOIN adoption_applications a ON a.id=h.application_id
            JOIN pets p ON p.id=a.pet_id
            WHERE ' . implode(' AND ', $applicationReviewWhereForPerformance) . '
            GROUP BY h.changed_by
         )
         SELECT u.id,u.full_name,u.role,COALESCE(l.actions,0)::int AS actions,
                COALESCE(p.reviews,0)::int AS pet_reviews,
                COALESCE(p.approved,0)::int AS pets_approved,
                COALESCE(p.rejected,0)::int AS pets_rejected,
                COALESCE(p.information_requests,0)::int AS information_requests,
                COALESCE(a.reviews,0)::int AS application_reviews
         FROM users u LEFT JOIN log_counts l ON l.user_id=u.id
         LEFT JOIN pet_reviews p ON p.user_id=u.id
         LEFT JOIN application_reviews a ON a.user_id=u.id
         WHERE u.role IN (\'admin\',\'staff\',\'investigator\')' . ($filters['admin_id'] !== null ? ' AND u.id=?' : '') . '
         ORDER BY (COALESCE(l.actions,0)+COALESCE(p.reviews,0)+COALESCE(a.reviews,0)) DESC,u.full_name',
        array_merge(
            [$filters['from'], $filters['to']],
            $petReviewParams,
            $applicationReviewParamsForPerformance,
            $filters['admin_id'] !== null ? [$filters['admin_id']] : []
        )
    );
    $pendingPetWhere = [
        analytics_date_clause('p.created_at'),
        'p.submission_owner_id IS NOT NULL',
        'p.review_status IN (\'Pending\',\'Resubmitted for Review\')',
        'p.updated_at < NOW()-INTERVAL \'48 hours\'',
    ];
    $pendingPetParams = [$filters['from'], $filters['to']];
    foreach ([
        'pet_type' => 'p.type',
        'pet_status' => 'p.status',
    ] as $key => $column) {
        if ($filters[$key] !== '') {
            $pendingPetWhere[] = "$column=?";
            $pendingPetParams[] = $filters[$key];
        }
    }
    if ($filters['review_status'] !== '') {
        $pendingPetWhere[] = 'p.review_status=?';
        $pendingPetParams[] = $filters['review_status'];
    }
    $pendingApplicationWhere = [
        analytics_date_clause('a.created_at'),
        'a.status IN (\'Pending\',\'Under Review\',\'For Interview\')',
        'a.updated_at < NOW()-INTERVAL \'48 hours\'',
    ];
    $pendingApplicationParams = [$filters['from'], $filters['to']];
    foreach ([
        'pet_type' => 'p.type',
        'pet_status' => 'p.status',
        'review_status' => 'p.review_status',
    ] as $key => $column) {
        if ($filters[$key] !== '') {
            $pendingApplicationWhere[] = "$column=?";
            $pendingApplicationParams[] = $filters[$key];
        }
    }
    if ($filters['application_status'] !== '') {
        $pendingApplicationWhere[] = 'a.status=?';
        $pendingApplicationParams[] = $filters['application_status'];
    }
    $pendingTasks = $fetchOne(
        'SELECT
            (SELECT COUNT(*) FROM pets p WHERE ' . implode(' AND ', $pendingPetWhere) . ') AS overdue_pet_reviews,
            (SELECT COUNT(*) FROM adoption_applications a JOIN pets p ON p.id=a.pet_id
               WHERE ' . implode(' AND ', $pendingApplicationWhere) . ') AS overdue_applications',
        array_merge($pendingPetParams, $pendingApplicationParams)
    );
    foreach ($pendingTasks as &$value) $value = (int)$value;
    unset($value);
    $activityFeedAdminFilter = $filters['admin_id'] !== null ? ' AND u.id=?' : '';
    $activityFeedAdminParams = $filters['admin_id'] !== null ? [$filters['admin_id']] : [];
    $petFeedWhere = [analytics_date_clause('h.created_at'), 'u.role IN (\'admin\',\'staff\',\'investigator\')'];
    $petFeedParams = [$filters['from'], $filters['to']];
    foreach ([
        'pet_type' => 'p.type',
        'pet_status' => 'p.status',
        'review_status' => 'p.review_status',
    ] as $key => $column) {
        if ($filters[$key] !== '') {
            $petFeedWhere[] = "$column=?";
            $petFeedParams[] = $filters[$key];
        }
    }
    if ($filters['admin_id'] !== null) {
        $petFeedWhere[] = 'u.id=?';
        $petFeedParams[] = $filters['admin_id'];
    }
    $applicationFeedWhere = [analytics_date_clause('h.created_at'), 'u.role IN (\'admin\',\'staff\',\'investigator\')'];
    $applicationFeedParams = [$filters['from'], $filters['to']];
    foreach ([
        'pet_type' => 'p.type',
        'pet_status' => 'p.status',
        'review_status' => 'p.review_status',
        'application_status' => 'a.status',
    ] as $key => $column) {
        if ($filters[$key] !== '') {
            $applicationFeedWhere[] = "$column=?";
            $applicationFeedParams[] = $filters[$key];
        }
    }
    if ($filters['admin_id'] !== null) {
        $applicationFeedWhere[] = 'u.id=?';
        $applicationFeedParams[] = $filters['admin_id'];
    }
    $adminFeed = $fetchAll(
        'SELECT * FROM (
            SELECT l.created_at,u.full_name AS actor,l.action AS action,
                   \'Activity\'::text AS record_type,NULL::int AS record_id,
                   l.details,NULL::text AS previous_status,NULL::text AS updated_status
            FROM activity_logs l JOIN users u ON u.id=l.user_id
            WHERE ' . analytics_date_clause('l.created_at') . ' AND u.role IN (\'admin\',\'staff\',\'investigator\')' .
                $activityFeedAdminFilter . '
            UNION ALL
            SELECT h.created_at,u.full_name,
                   \'PET_REVIEW\'::text,\'Pet submission\'::text,p.id,
                   h.public_note,h.from_status,h.to_status
            FROM pet_submission_history h JOIN pets p ON p.id=h.pet_id
            JOIN users u ON u.id=h.changed_by
            WHERE ' . implode(' AND ', array_merge($petFeedWhere, ['p.submission_owner_id IS NOT NULL'])) . '
            UNION ALL
            SELECT h.created_at,u.full_name,
                   \'APPLICATION_REVIEW\'::text,\'Adoption application\'::text,a.id,
                   h.public_note,h.from_status,h.to_status
            FROM adoption_status_history h JOIN adoption_applications a ON a.id=h.application_id
            JOIN pets p ON p.id=a.pet_id JOIN users u ON u.id=h.changed_by
            WHERE ' . implode(' AND ', $applicationFeedWhere) . '
         ) events ORDER BY created_at DESC LIMIT 25',
        array_merge(
            [$filters['from'], $filters['to']],
            $activityFeedAdminParams,
            $petFeedParams,
            $applicationFeedParams
        )
    );

    $grain = $filters['grain'];
    $groupExpression = $grain === 'day' ? 'date_trunc(\'day\', %s)' : 'date_trunc(\'month\', %s)';
    $format = $grain === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM';
    $loadSeries = static function (string $table, string $dateColumn, string $where, array $params, string $countExpression = 'COUNT(*)') use (
        $fetchAll, $groupExpression, $format
    ): array {
        $group = sprintf($groupExpression, $dateColumn);
        return $fetchAll(
            "SELECT to_char($group,'$format') AS bucket,{$countExpression}::int AS count
             FROM $table WHERE $where GROUP BY 1 ORDER BY 1",
            $params
        );
    };
    $periodCursor = $grain === 'day'
        ? new DateTimeImmutable($filters['from'])
        : (new DateTimeImmutable($filters['from']))->modify('first day of this month');
    $periodEnd = $grain === 'day'
        ? new DateTimeImmutable($filters['to'])
        : (new DateTimeImmutable($filters['to']))->modify('first day of this month');
    $trends = [];
    while ($periodCursor <= $periodEnd) {
        $bucket = $periodCursor->format($grain === 'day' ? 'Y-m-d' : 'Y-m');
        $trends[$bucket] = [
            'bucket' => $bucket,'registrations' => 0,'pet_submissions' => 0,
            'applications' => 0,'adoptions' => 0,'notifications' => 0,
        ];
        $periodCursor = $periodCursor->modify($grain === 'day' ? '+1 day' : '+1 month');
    }
    $series = [
        'registrations' => $loadSeries('users', 'created_at', analytics_date_clause('created_at'), [$filters['from'], $filters['to']]),
        'pet_submissions' => $loadSeries(
            'pets p', 'p.created_at', implode(' AND ', $petWhere) . ' AND p.submission_owner_id IS NOT NULL',
            $petParams
        ),
        'applications' => $loadSeries(
            'adoption_applications a JOIN pets p ON p.id=a.pet_id', 'a.created_at',
            implode(' AND ', $applicationWhere), $applicationParams
        ),
        'adoptions' => $loadSeries(
            'adoption_history h JOIN pets p ON p.id=h.pet_id JOIN adoption_applications a ON a.id=h.application_id', 'h.adoption_date',
            analytics_date_clause('h.adoption_date') .
                ($filters['pet_type'] !== '' ? ' AND p.type=?' : '') .
                ($filters['pet_status'] !== '' ? ' AND p.status=?' : '') .
                ($filters['review_status'] !== '' ? ' AND p.review_status=?' : '') .
                ($filters['application_status'] !== '' ? ' AND a.status=?' : '') .
                ($filters['admin_id'] !== null ? ' AND h.approved_by=?' : ''),
            array_merge(
                [$filters['from'], $filters['to']],
                $filters['pet_type'] !== '' ? [$filters['pet_type']] : [],
                $filters['pet_status'] !== '' ? [$filters['pet_status']] : [],
                $filters['review_status'] !== '' ? [$filters['review_status']] : [],
                $filters['application_status'] !== '' ? [$filters['application_status']] : [],
                $filters['admin_id'] !== null ? [$filters['admin_id']] : []
            ),
            'COUNT(DISTINCT h.pet_id)'
        ),
        'notifications' => $loadSeries('notifications', 'created_at', analytics_date_clause('created_at'), [$filters['from'], $filters['to']]),
    ];
    foreach ($series as $key => $rows) {
        foreach ($rows as $row) {
            if (isset($trends[$row['bucket']])) $trends[$row['bucket']][$key] = (int)$row['count'];
        }
    }

    return [
        'filters' => $filters,
        'totals' => $current,
        'all_time_totals' => $allTime,
        'reviewers' => $reviewers,
        'previous_period' => $previous,
        'percentage_changes' => $changes,
        'users' => [
            'verification' => $usersByVerification,
            'by_role' => $usersByRole,
            'most_active' => $userActivity,
            'participation' => array_map('intval', $participation),
        ],
        'pets' => [
            'by_type' => $petsByType,
            'by_status' => $petsByStatus,
            'by_gender' => $petsByGender,
            'by_age' => $petsByAge,
            'vaccination' => $vaccination,
            'health_information' => $healthNotes,
        ],
        'adoptions' => [
            'by_application_status' => $applicationsByStatus,
            'adopted_by_type' => $adoptedByType,
            'success_rate' => $current['eligible_applications'] > 0
                ? round(($current['completed_applications'] / $current['eligible_applications']) * 100, 1) : 0,
            'average_days_to_adoption' => $adoptionDuration['average_days_to_adoption'] ?? null,
            'average_review_hours' => $applicationReviewStats['average_application_review_hours'] ?? null,
        ],
        'rehoming' => [
            'by_status' => $rehomingStatuses,
            'information_requests' => $reviewEvents['information_requests'],
            'owner_responses' => $reviewEvents['owner_responses'],
            'repeated_requests' => $repeatedRequests,
            'average_review_hours' => $reviewHours['average_review_hours'] ?? null,
            'average_owner_response_hours' => $ownerResponseHours['average_owner_response_hours'] ?? null,
            'completion_rate' => $current['approved_submissions'] > 0
                ? round(($current['successful_rehomings_from_period_submissions'] / $current['approved_submissions']) * 100, 1) : 0,
            'completed_for_selected_submissions' => $current['successful_rehomings_from_period_submissions'],
        ],
        'notifications' => [
            'summary' => array_map('intval', $notificationSummary),
            'by_type' => $notificationsByType,
            'delivery_failures_tracked' => false,
        ],
        'email_verification' => [
            'codes_sent' => (int)$verificationSummary['codes_sent'],
            'successful_verifications' => (int)$verificationSummary['successful_verifications'],
            'failed_attempts' => (int)$verificationSummary['failed_attempts'],
            'success_rate' => (int)$verificationSummary['codes_sent'] > 0
                ? round(((int)$verificationSummary['successful_verifications'] / (int)$verificationSummary['codes_sent']) * 100, 1) : 0,
            'retention_days' => 30,
            'delivery_failures_tracked' => false,
        ],
        'admin_performance' => $adminPerformance,
        'admin_activity' => $adminFeed,
        'pending_tasks' => $pendingTasks,
        'trends' => array_values($trends),
    ];
}

function analytics_report_data(PDO $pdo, array $filters): array {
    $report = $_GET['report'] ?? 'complete';
    if (!is_string($report) || !in_array($report, [
        'users','pets','applications','successful_adoptions','rehoming','admin_activity','notifications','complete',
    ], true)) {
        respond(['error' => 'Choose a valid analytics report.'], 422);
    }
    $requestedPage = filter_var($_GET['page'] ?? 1, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    $perPage = filter_var($_GET['per_page'] ?? 50, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 200]]);
    if ($requestedPage === false || $perPage === false) {
        respond(['error' => 'Report page and page size must be valid positive numbers (maximum 200 rows per page).'], 422);
    }

    $titles = [
        'users' => 'User Registration Report',
        'pets' => 'Pet Listings Report',
        'applications' => 'Adoption Applications Report',
        'successful_adoptions' => 'Successful Adoptions Report',
        'rehoming' => 'Pet Rehoming Report',
        'admin_activity' => 'Admin Activity Report',
        'notifications' => 'Notification Report',
        'complete' => 'Complete System Analytics Report',
    ];
    $params = [];
    $columns = [];
    $selectSql = '';
    $fromSql = '';
    $whereSql = '';
    $orderSql = '';

    if ($report === 'complete') {
        $data = analytics_data($pdo, $filters);
        $rows = [];
        foreach ([
            'totals' => $data['totals'],
            'all-time totals' => $data['all_time_totals'],
            'percentage changes' => $data['percentage_changes'],
            'adoptions' => [
                'adoption success rate (%)' => $data['adoptions']['success_rate'],
                'average days to adoption' => $data['adoptions']['average_days_to_adoption'],
                'average review hours' => $data['adoptions']['average_review_hours'],
            ],
            'rehoming' => [
                'completion rate (%)' => $data['rehoming']['completion_rate'],
                'information requests' => $data['rehoming']['information_requests'],
                'owner responses' => $data['rehoming']['owner_responses'],
                'repeated requests' => $data['rehoming']['repeated_requests'],
                'average review hours' => $data['rehoming']['average_review_hours'],
                'average owner response hours' => $data['rehoming']['average_owner_response_hours'],
            ],
            'email verification' => [
                'codes sent (retained 30 days)' => $data['email_verification']['codes_sent'],
                'successful verifications' => $data['email_verification']['successful_verifications'],
                'failed attempts' => $data['email_verification']['failed_attempts'],
                'success rate (%)' => $data['email_verification']['success_rate'],
                'delivery failures tracked' => 'No',
            ],
            'notifications' => $data['notifications']['summary'],
        ] as $section => $metrics) {
            foreach ($metrics as $metric => $value) {
                if (is_array($value)) {
                    foreach ($value as $nestedMetric => $nestedValue) {
                        $rows[] = ['section' => $section, 'metric' => (string)$nestedMetric, 'value' => $nestedValue];
                    }
                } else {
                    $rows[] = ['section' => $section, 'metric' => (string)$metric, 'value' => $value];
                }
            }
        }
        $columns = ['section','metric','value'];
        $total = count($rows);
        $page = min((int)$requestedPage, max(1, (int)ceil($total / (int)$perPage)));
        return [
            'report' => $report,
            'title' => $titles[$report],
            'generated_at' => date(DATE_ATOM),
            'filters' => $filters,
            'columns' => $columns,
            'rows' => array_slice($rows, ($page - 1) * (int)$perPage, (int)$perPage),
            'pagination' => ['page' => $page,'per_page' => (int)$perPage,'total' => $total,
                'total_pages' => max(1, (int)ceil($total / (int)$perPage))],
        ];
    }

    switch ($report) {
        case 'users':
            $selectSql = 'u.id AS user_id,u.role,u.is_verified,u.is_active,u.created_at';
            $fromSql = 'users u';
            $whereSql = analytics_date_clause('u.created_at');
            $params = [$filters['from'], $filters['to']];
            $orderSql = 'u.created_at DESC,u.id DESC';
            $columns = ['user_id','role','is_verified','is_active','created_at'];
            break;
        case 'pets':
            [$where, $params] = analytics_pet_scope('p', $filters, $filters['from'], $filters['to']);
            $selectSql = 'p.id AS pet_id,p.name,p.type,p.breed,p.age_months,p.gender,p.status,p.review_status,
                          p.vaccination_status,(NULLIF(BTRIM(p.health_info),\'\') IS NOT NULL) AS has_health_information,
                          p.created_at,p.reviewed_at';
            $fromSql = 'pets p';
            $whereSql = implode(' AND ', $where);
            $orderSql = 'p.created_at DESC,p.id DESC';
            $columns = ['pet_id','name','type','breed','age_months','gender','status','review_status',
                'vaccination_status','has_health_information','created_at','reviewed_at'];
            break;
        case 'applications':
            [$where, $params] = analytics_application_scope('a', 'p', $filters, $filters['from'], $filters['to']);
            $selectSql = '\'APP-\' || LPAD(a.id::text,6,\'0\') AS application_code,p.name AS pet_name,p.type,
                          a.status,a.created_at,a.reviewed_at,reviewer.full_name AS reviewer';
            $fromSql = 'adoption_applications a JOIN pets p ON p.id=a.pet_id
                        LEFT JOIN users reviewer ON reviewer.id=a.reviewed_by';
            $whereSql = implode(' AND ', $where);
            $orderSql = 'a.created_at DESC,a.id DESC';
            $columns = ['application_code','pet_name','type','status','created_at','reviewed_at','reviewer'];
            break;
        case 'successful_adoptions':
            $where = [analytics_date_clause('h.adoption_date')];
            $params = [$filters['from'], $filters['to']];
            foreach ([
                'pet_type' => 'p.type',
                'pet_status' => 'p.status',
                'review_status' => 'p.review_status',
                'application_status' => 'a.status',
            ] as $key => $column) {
                if ($filters[$key] !== '') {
                    $where[] = "$column=?";
                    $params[] = $filters[$key];
                }
            }
            if ($filters['admin_id'] !== null) {
                $where[] = 'h.approved_by=?';
                $params[] = $filters['admin_id'];
            }
            $selectSql = 'h.adoption_date,p.name AS pet_name,p.type,
                          \'APP-\' || LPAD(a.id::text,6,\'0\') AS application_code,
                          CASE WHEN p.submission_owner_id IS NULL THEN \'Shelter listing\' ELSE \'Rehoming submission\' END AS listing_source,
                          approver.full_name AS approved_by';
            $fromSql = 'adoption_history h JOIN pets p ON p.id=h.pet_id
                        JOIN adoption_applications a ON a.id=h.application_id
                        LEFT JOIN users approver ON approver.id=h.approved_by';
            $whereSql = implode(' AND ', $where);
            $orderSql = 'h.adoption_date DESC,h.application_id DESC';
            $columns = ['adoption_date','pet_name','type','application_code','listing_source','approved_by'];
            break;
        case 'rehoming':
            [$where, $params] = analytics_pet_scope('p', $filters, $filters['from'], $filters['to']);
            $where[] = 'p.submission_owner_id IS NOT NULL';
            $selectSql = 'p.id AS pet_id,p.name,p.type,p.breed,p.review_status,p.status,p.created_at,p.reviewed_at,
                          (SELECT COUNT(*) FROM pet_submission_history h WHERE h.pet_id=p.id AND h.to_status=\'Needs More Information\')::int AS information_requests,
                          (SELECT COUNT(*) FROM pet_submission_history h WHERE h.pet_id=p.id AND h.to_status=\'Resubmitted for Review\')::int AS owner_responses';
            $fromSql = 'pets p';
            $whereSql = implode(' AND ', $where);
            $orderSql = 'p.created_at DESC,p.id DESC';
            $columns = ['pet_id','name','type','breed','review_status','status','created_at','reviewed_at',
                'information_requests','owner_responses'];
            break;
        case 'notifications':
            $selectSql = 'n.event_type AS category,n.title,n.created_at,(n.read_at IS NOT NULL) AS is_read';
            $fromSql = 'notifications n';
            $whereSql = analytics_date_clause('n.created_at');
            $params = [$filters['from'], $filters['to']];
            $orderSql = 'n.created_at DESC,n.id DESC';
            $columns = ['category','title','created_at','is_read'];
            break;
        case 'admin_activity':
            $petActivityFilters = '';
            $petActivityParams = [];
            foreach ([
                'pet_type' => 'p.type',
                'pet_status' => 'p.status',
                'review_status' => 'p.review_status',
            ] as $key => $column) {
                if ($filters[$key] !== '') {
                    $petActivityFilters .= " AND $column=?";
                    $petActivityParams[] = $filters[$key];
                }
            }
            $applicationActivityFilters = $petActivityFilters;
            $applicationActivityParams = $petActivityParams;
            if ($filters['application_status'] !== '') {
                $applicationActivityFilters .= ' AND a.status=?';
                $applicationActivityParams[] = $filters['application_status'];
            }
            $activityEvents = '(
                SELECT l.created_at,u.full_name AS administrator,l.action AS action,
                       \'Activity\'::text AS record_type,NULL::int AS record_id,l.details,
                       NULL::text AS previous_status,NULL::text AS updated_status
                FROM activity_logs l JOIN users u ON u.id=l.user_id
                WHERE ' . analytics_date_clause('l.created_at') . ' AND u.role IN (\'admin\',\'staff\',\'investigator\')' .
                    ($filters['admin_id'] !== null ? ' AND u.id=?' : '') . '
                UNION ALL
                SELECT h.created_at,u.full_name,\'PET_REVIEW\'::text,\'Pet submission\'::text,p.id,
                       h.public_note,h.from_status,h.to_status
                FROM pet_submission_history h JOIN pets p ON p.id=h.pet_id
                JOIN users u ON u.id=h.changed_by
                WHERE ' . analytics_date_clause('h.created_at') . ' AND u.role IN (\'admin\',\'staff\',\'investigator\')' .
                    ($filters['admin_id'] !== null ? ' AND u.id=?' : '') .
                    $petActivityFilters . '
                UNION ALL
                SELECT h.created_at,u.full_name,\'APPLICATION_REVIEW\'::text,\'Adoption application\'::text,a.id,
                       h.public_note,h.from_status,h.to_status
                FROM adoption_status_history h JOIN adoption_applications a ON a.id=h.application_id
                JOIN pets p ON p.id=a.pet_id JOIN users u ON u.id=h.changed_by
                WHERE ' . analytics_date_clause('h.created_at') . ' AND u.role IN (\'admin\',\'staff\',\'investigator\')' .
                    ($filters['admin_id'] !== null ? ' AND u.id=?' : '') .
                    $applicationActivityFilters . '
            ) admin_events';
            $params = array_merge(
                [$filters['from'], $filters['to']],
                $filters['admin_id'] !== null ? [$filters['admin_id']] : [],
                [$filters['from'], $filters['to']],
                $filters['admin_id'] !== null ? [$filters['admin_id']] : [],
                $petActivityParams,
                [$filters['from'], $filters['to']],
                $filters['admin_id'] !== null ? [$filters['admin_id']] : [],
                $applicationActivityParams
            );
            $countStmt = $pdo->prepare("SELECT COUNT(*) FROM $activityEvents");
            $countStmt->execute($params);
            $total = (int)$countStmt->fetchColumn();
            $page = min((int)$requestedPage, max(1, (int)ceil($total / (int)$perPage)));
            $offset = ($page - 1) * (int)$perPage;
            $stmt = $pdo->prepare(
                "SELECT created_at,administrator,action,record_type,record_id,details,previous_status,updated_status
                 FROM $activityEvents ORDER BY created_at DESC LIMIT ? OFFSET ?"
            );
            $stmt->execute(array_merge($params, [(int)$perPage, $offset]));
            return [
                'report' => $report,'title' => $titles[$report],'generated_at' => date(DATE_ATOM),
                'filters' => $filters,
                'columns' => ['created_at','administrator','action','record_type','record_id','details','previous_status','updated_status'],
                'rows' => $stmt->fetchAll(),
                'pagination' => ['page' => $page,'per_page' => (int)$perPage,'total' => $total,
                    'total_pages' => max(1, (int)ceil($total / (int)$perPage))],
            ];
    }

    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM $fromSql WHERE $whereSql");
    $countStmt->execute($params);
    $total = (int)$countStmt->fetchColumn();
    $page = min((int)$requestedPage, max(1, (int)ceil($total / (int)$perPage)));
    $offset = ($page - 1) * (int)$perPage;
    $stmt = $pdo->prepare("SELECT $selectSql FROM $fromSql WHERE $whereSql ORDER BY $orderSql LIMIT ? OFFSET ?");
    $stmt->execute(array_merge($params, [(int)$perPage, $offset]));
    return [
        'report' => $report,
        'title' => $titles[$report],
        'generated_at' => date(DATE_ATOM),
        'filters' => $filters,
        'columns' => $columns,
        'rows' => $stmt->fetchAll(),
        'pagination' => ['page' => $page,'per_page' => (int)$perPage,'total' => $total,
            'total_pages' => max(1, (int)ceil($total / (int)$perPage))],
    ];
}

function application_text(array $data, string $key, int $maxLength, string $label, bool $required = true): string {
    $value = $data[$key] ?? '';
    if (!is_string($value)) respond(['error' => "$label must be plain text."], 422);
    $value = clean($value);
    if (($required && $value === '') || mb_strlen($value) > $maxLength) {
        respond(['error' => "$label is required and must be at most $maxLength characters."], 422);
    }
    return $value;
}

function application_boolean(array $data, string $key, string $label): bool {
    $value = $data[$key] ?? null;
    if (is_bool($value)) return $value;
    if (is_string($value) && in_array(strtolower($value), ['true','false'], true)) {
        return strtolower($value) === 'true';
    }
    respond(['error' => "Choose a valid answer for $label."], 422);
}

function private_document_directory(): string {
    global $config;
    $directory = $config['adoption_document_dir'];
    if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
        respond(['error' => 'Private document storage could not be prepared.'], 500);
    }
    $realDirectory = realpath($directory);
    if ($realDirectory === false) {
        respond(['error' => 'Private document storage is unavailable.'], 500);
    }
    $documentRoot = realpath((string)($_SERVER['DOCUMENT_ROOT'] ?? ''));
    if ($documentRoot !== false) {
        $normalize = static fn(string $path): string => strtolower(rtrim(
            str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $path),
            DIRECTORY_SEPARATOR
        ));
        $root = $normalize($documentRoot);
        $private = $normalize($realDirectory);
        if ($private === $root || str_starts_with($private, $root . DIRECTORY_SEPARATOR)) {
            respond(['error' => 'Private document storage must be outside the public web root.'], 500);
        }
    }
    return $realDirectory;
}

function validate_application_uploads(): array {
    $types = [
        'valid_id' => ['required' => true],
        'proof_of_address' => ['required' => false],
        'home_photo' => ['required' => false],
    ];
    $mimeExtensions = [
        'image/jpeg' => ['jpg', 'jpeg'],
        'image/png' => ['png'],
        'application/pdf' => ['pdf'],
    ];
    $uploads = [];
    foreach ($types as $field => $rules) {
        $file = $_FILES[$field] ?? null;
        if ($file === null || ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
            if ($rules['required']) respond(['error' => 'Upload a valid ID to submit your application.'], 422);
            continue;
        }
        if (!is_array($file) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            respond(['error' => 'One of the uploaded documents could not be received.'], 422);
        }
        $size = (int)($file['size'] ?? 0);
        if ($size < 1 || $size > 2097152 || !is_uploaded_file((string)($file['tmp_name'] ?? ''))) {
            respond(['error' => 'Each document must be a non-empty JPG, PNG, or PDF file no larger than 2 MB.'], 422);
        }
        $finfo = finfo_open(FILEINFO_MIME_TYPE);
        if ($finfo === false) respond(['error' => 'Document type validation is unavailable.'], 500);
        $mimeType = finfo_file($finfo, $file['tmp_name']);
        finfo_close($finfo);
        $extension = strtolower(pathinfo((string)($file['name'] ?? ''), PATHINFO_EXTENSION));
        if (!is_string($mimeType) || !isset($mimeExtensions[$mimeType]) ||
            !in_array($extension, $mimeExtensions[$mimeType], true)) {
            respond(['error' => 'Documents must be matching JPG, PNG, or PDF files.'], 422);
        }
        $originalName = basename(str_replace('\\', '/', (string)($file['name'] ?? 'document')));
        $originalName = preg_replace('/[\x00-\x1F\x7F]/u', '', $originalName) ?: 'document';
        $uploads[] = [
            'document_type' => $field,
            'tmp_name' => $file['tmp_name'],
            'original_name' => mb_substr($originalName, 0, 255),
            'mime_type' => $mimeType,
            'size_bytes' => $size,
            'extension' => $mimeType === 'image/jpeg' ? 'jpg' : ($mimeType === 'image/png' ? 'png' : 'pdf'),
        ];
    }
    return $uploads;
}

function json_user(array $user): array {
    return [
        'id' => (int)$user['id'],
        'full_name' => $user['full_name'],
        'email' => $user['email'],
        'role' => $user['role'],
        'branch_id' => isset($user['branch_id']) ? (int)$user['branch_id'] : null,
        'phone' => $user['phone'],
        'address' => $user['address'],
        'is_verified' => bool_value($user['is_verified']),
    ];
}

function image_upload(?string $current = null): ?string {
    global $config;
    if (empty($_FILES['photo']) || $_FILES['photo']['error'] === UPLOAD_ERR_NO_FILE) return $current;
    $file = $_FILES['photo'];
    if ($file['error'] !== UPLOAD_ERR_OK || $file['size'] > $config['upload_max_bytes']) {
        respond(['error' => 'Choose an image smaller than 2 MB.'], 422);
    }
    $info = @getimagesize($file['tmp_name']);
    $mime = $info['mime'] ?? '';
    $extensions = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    if (!$info || !isset($extensions[$mime])) {
        respond(['error' => 'Pet photos must be JPG, PNG, or WebP images.'], 422);
    }
    if (!is_dir($config['upload_dir']) && !mkdir($config['upload_dir'], 0755, true)) {
        respond(['error' => 'The photo upload folder could not be created.'], 500);
    }
    $name = bin2hex(random_bytes(16)) . '.' . $extensions[$mime];
    if (!move_uploaded_file($file['tmp_name'], $config['upload_dir'] . $name)) {
        respond(['error' => 'The photo could not be saved.'], 500);
    }
    return 'uploads/pets/' . $name;
}

function validate_owner_pet_photos(bool $required = true): array {
    $files = $_FILES['photos'] ?? null;
    if (!$files || !isset($files['name']) || !is_array($files['name'])) {
        if ($required) respond(['error' => 'Upload at least one pet photo.'], 422);
        return [];
    }
    $count = count($files['name']);
    if ($count < 1 || $count > 6) {
        respond(['error' => 'Upload between 1 and 6 pet photos.'], 422);
    }
    $hasUpload = false;
    foreach ($files['error'] as $error) {
        if ($error !== UPLOAD_ERR_NO_FILE) $hasUpload = true;
    }
    if (!$hasUpload) {
        if ($required) respond(['error' => 'Upload at least one pet photo.'], 422);
        return [];
    }
    $uploads = [];
    foreach ($files['name'] as $index => $originalName) {
        $error = $files['error'][$index] ?? UPLOAD_ERR_NO_FILE;
        if ($error === UPLOAD_ERR_NO_FILE) continue;
        if ($error !== UPLOAD_ERR_OK || !is_uploaded_file((string)($files['tmp_name'][$index] ?? ''))) {
            respond(['error' => 'One of the pet photos could not be received.'], 422);
        }
        $size = (int)($files['size'][$index] ?? 0);
        if ($size < 1 || $size > 2097152) {
            respond(['error' => 'Each pet photo must be no larger than 2 MB.'], 422);
        }
        $info = @getimagesize($files['tmp_name'][$index]);
        $mime = $info['mime'] ?? '';
        $extensions = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
        if (!$info || !isset($extensions[$mime])) {
            respond(['error' => 'Pet photos must be JPG, PNG, or WebP images.'], 422);
        }
        $uploads[] = [
            'tmp_name' => $files['tmp_name'][$index],
            'extension' => $extensions[$mime],
            'original_name' => basename(str_replace('\\', '/', (string)$originalName)),
            'mime_type' => $mime,
            'size_bytes' => $size,
        ];
    }
    return $uploads;
}

function store_owner_pet_photo(array $upload): string {
    global $config;
    if (!is_dir($config['upload_dir']) && !mkdir($config['upload_dir'], 0755, true)) {
        throw new RuntimeException('The photo upload folder could not be created.');
    }
    $name = bin2hex(random_bytes(16)) . '.' . $upload['extension'];
    if (!move_uploaded_file($upload['tmp_name'], $config['upload_dir'] . $name)) {
        throw new RuntimeException('A pet photo could not be saved.');
    }
    return 'uploads/pets/' . $name;
}

function validate_submission_documents(): array {
    $files = $_FILES['supporting_documents'] ?? null;
    if (!$files || !isset($files['name']) || !is_array($files['name'])) return [];
    if (count($files['name']) > 4) {
        respond(['error' => 'Upload no more than 4 supporting documents.'], 422);
    }

    $mimeExtensions = [
        'image/jpeg' => ['jpg','jpeg'],
        'image/png' => ['png'],
        'image/webp' => ['webp'],
        'application/pdf' => ['pdf'],
    ];
    $uploads = [];
    foreach ($files['name'] as $index => $name) {
        $error = $files['error'][$index] ?? UPLOAD_ERR_NO_FILE;
        if ($error === UPLOAD_ERR_NO_FILE) continue;
        if ($error !== UPLOAD_ERR_OK || !is_uploaded_file((string)($files['tmp_name'][$index] ?? ''))) {
            respond(['error' => 'One of the supporting documents could not be received.'], 422);
        }
        $size = (int)($files['size'][$index] ?? 0);
        if ($size < 1 || $size > 2097152) {
            respond(['error' => 'Each supporting document must be no larger than 2 MB.'], 422);
        }
        $finfo = finfo_open(FILEINFO_MIME_TYPE);
        if ($finfo === false) respond(['error' => 'Document type validation is unavailable.'], 500);
        $mimeType = finfo_file($finfo, $files['tmp_name'][$index]);
        finfo_close($finfo);
        $extension = strtolower(pathinfo((string)$name, PATHINFO_EXTENSION));
        if (!is_string($mimeType) || !isset($mimeExtensions[$mimeType]) ||
            !in_array($extension, $mimeExtensions[$mimeType], true)) {
            respond(['error' => 'Supporting documents must be matching JPG, PNG, WebP, or PDF files.'], 422);
        }
        $originalName = basename(str_replace('\\', '/', (string)$name));
        $originalName = preg_replace('/[\x00-\x1F\x7F]/u', '', $originalName) ?: 'document';
        $uploads[] = [
            'tmp_name' => $files['tmp_name'][$index],
            'extension' => $mimeType === 'image/jpeg' ? 'jpg' : $extension,
            'original_name' => mb_substr($originalName, 0, 255),
            'mime_type' => $mimeType,
            'size_bytes' => $size,
        ];
    }
    return $uploads;
}

function private_submission_directory(): string {
    $directory = private_document_directory() . DIRECTORY_SEPARATOR . 'pet-submissions';
    if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
        throw new RuntimeException('Private submission storage could not be prepared.');
    }
    $realDirectory = realpath($directory);
    if ($realDirectory === false) {
        throw new RuntimeException('Private submission storage is unavailable.');
    }
    return $realDirectory;
}

function store_submission_document(array $upload): string {
    $storageName = 'rehoming_' . bin2hex(random_bytes(24)) . '.' . $upload['extension'];
    $target = private_submission_directory() . DIRECTORY_SEPARATOR . $storageName;
    if (!move_uploaded_file($upload['tmp_name'], $target)) {
        throw new RuntimeException('A supporting document could not be stored securely.');
    }
    return $storageName;
}

function submission_snapshot(array $pet): array {
    $fields = [
        'name','type','breed','age_months','gender','size','color','description','health_info',
        'vaccination_status','neutered_status','rehoming_reason',
    ];
    $snapshot = [];
    foreach ($fields as $field) $snapshot[$field] = $pet[$field] ?? null;
    return $snapshot;
}

function create_pet_submission_notification(
    PDO $pdo,
    int $userId,
    int $petId,
    string $eventType,
    string $title,
    string $message,
    string $dedupeKey
): void {
    $stmt = $pdo->prepare(
        'INSERT INTO notifications (user_id,pet_id,branch_id,event_type,title,message,dedupe_key)
         VALUES (?,?,(SELECT branch_id FROM pets WHERE id=?),?,?,?,?)
         ON CONFLICT (user_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING'
    );
    $stmt->execute([$userId, $petId, $petId, $eventType, $title, mb_substr($message, 0, 240), $dedupeKey]);
}

function pet_submission_history(int $petId): array {
    $stmt = db()->prepare(
        'SELECT h.id,h.from_status,h.to_status,h.changed_by,h.public_note,h.details,h.created_at,
                u.full_name AS changed_by_name
         FROM pet_submission_history h LEFT JOIN users u ON u.id=h.changed_by
         WHERE h.pet_id=? ORDER BY h.created_at,h.id'
    );
    $stmt->execute([$petId]);
    $history = $stmt->fetchAll();
    $attachments = db()->prepare(
        'SELECT id,attachment_type,photo_path,original_name,mime_type,size_bytes,created_at
         FROM pet_submission_attachments WHERE history_id=? ORDER BY id'
    );
    foreach ($history as &$event) {
        $attachments->execute([$event['id']]);
        $event['attachments'] = $attachments->fetchAll();
    }
    unset($event);
    return $history;
}

function verification_ip_hash(): string {
    return hash('sha256', (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown'));
}

function verification_rate_available(PDO $pdo, int $userId, string $ipHash): bool {
    $ipLimit = $pdo->prepare(
        "SELECT COUNT(*) FROM email_verifications
         WHERE request_ip_hash=? AND created_at >= NOW() - INTERVAL '15 minutes'"
    );
    $ipLimit->execute([$ipHash]);
    if ((int)$ipLimit->fetchColumn() >= 10) return false;

    $userLimit = $pdo->prepare(
        "SELECT
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '15 minutes') AS recent,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '1 day') AS daily
         FROM email_verifications WHERE user_id=?"
    );
    $userLimit->execute([$userId]);
    $counts = $userLimit->fetch();
    return (int)$counts['recent'] < 3 && (int)$counts['daily'] < 10;
}

function issue_email_verification(
    PDO $pdo,
    int $userId,
    string $recipientEmail,
    string $purpose,
    string $ipHash
): string {
    $pdo->exec("DELETE FROM email_verifications WHERE created_at < NOW() - INTERVAL '30 days'");
    $pdo->prepare(
        "UPDATE email_verifications SET invalidated_at=NOW()
         WHERE user_id=? AND verified_at IS NULL AND invalidated_at IS NULL"
    )->execute([$userId]);

    $code = (string)random_int(100000, 999999);
    $pdo->prepare(
        "INSERT INTO email_verifications
            (user_id,recipient_email,purpose,verification_code_hash,expires_at,resend_available_at,request_ip_hash)
         VALUES (?,?,?, ?,NOW() + INTERVAL '5 minutes',NOW() + INTERVAL '60 seconds',?)"
    )->execute([$userId, $recipientEmail, $purpose, password_hash($code, PASSWORD_DEFAULT), $ipHash]);
    return $code;
}

function send_smtp_email(
    string $email,
    string $name,
    string $subject,
    string $htmlBody,
    string $textBody,
    string $context
): bool {
    global $config, $requestId;
    $settings = $config['mail'];
    if ($settings['host'] === '' || !filter_var($settings['from_address'], FILTER_VALIDATE_EMAIL) ||
        !in_array($settings['encryption'], ['tls','ssl','none'], true) ||
        (($settings['username'] === '') !== ($settings['password'] === ''))) {
        error_log(sprintf('[%s] %s email delivery is not configured.', $requestId, $context));
        return false;
    }

    require_once __DIR__ . '/vendor/autoload.php';
    $mailer = new \PHPMailer\PHPMailer\PHPMailer(true);
    try {
        $mailer->isSMTP();
        $mailer->Host = $settings['host'];
        $mailer->Port = $settings['port'];
        $mailer->SMTPAuth = $settings['username'] !== '';
        $mailer->Username = $settings['username'];
        $mailer->Password = $settings['password'];
        $mailer->Timeout = 10;
        $mailer->SMTPDebug = 0;
        $mailer->SMTPAutoTLS = $settings['encryption'] === 'tls';
        $mailer->Encoding = \PHPMailer\PHPMailer\PHPMailer::ENCODING_BASE64;
        $mailer->SMTPSecure = match ($settings['encryption']) {
            'tls' => \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_STARTTLS,
            'ssl' => \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_SMTPS,
            default => '',
        };
        $mailer->CharSet = \PHPMailer\PHPMailer\PHPMailer::CHARSET_UTF8;
        $mailer->setFrom($settings['from_address'], $settings['from_name']);
        $mailer->addAddress($email, $name);
        $mailer->Subject = $subject;
        $mailer->isHTML(true);
        $mailer->Body = $htmlBody;
        $mailer->AltBody = $textBody;
        $mailer->send();
        return true;
    } catch (\PHPMailer\PHPMailer\Exception $e) {
        error_log(sprintf(
            '[%s] %s email delivery failed: %s',
            $requestId,
            $context,
            $e->getMessage()
        ));
        return false;
    }
}

function send_email_verification(string $email, string $name, string $code, string $purpose = 'registration'): bool {
    $isEmailChange = $purpose === 'email_change';
    $recipientName = $name;
    $verificationCode = $code;
    $verificationPurpose = $purpose;
    ob_start();
    require __DIR__ . '/email_templates/verification.php';
    $htmlBody = (string)ob_get_clean();
    $textBody = $isEmailChange
        ? "Hello $name.\n\nYour code to verify your new Happy Tails email address is $code. "
            . "It expires in 5 minutes. Never share this code with anyone."
        : "Welcome to Happy Tails, $name.\n\nYour email verification code is $code. "
            . "It expires in 5 minutes. Never share this code with anyone.";
    return send_smtp_email(
        $email,
        $name,
        $isEmailChange ? 'Verify Your New Pet Adoption System Email' : 'Verify Your Pet Adoption System Account',
        $htmlBody,
        $textBody,
        'Verification'
    );
}

function send_password_reset_email(string $email, string $name, ?string $code = null): bool {
    $recipientName = $name;
    $recoveryCode = $code;
    $emailType = $code === null ? 'password_changed' : 'recovery_code';
    ob_start();
    require __DIR__ . '/email_templates/password_reset.php';
    $htmlBody = (string)ob_get_clean();
    $textBody = $code === null
        ? "Hello $name.\n\nYour Happy Tails account password was changed. If you did not make this change, contact the shelter immediately."
        : "Hello $name.\n\nYour Happy Tails password reset code is $code. It expires in 5 minutes. If you did not request this reset, you can ignore this message.";
    return send_smtp_email(
        $email,
        $name,
        $code === null ? 'Your Happy Tails Password Was Changed' : 'Reset Your Happy Tails Password',
        $htmlBody,
        $textBody,
        'Password recovery'
    );
}

if ($method !== 'GET' && !in_array($action, ['register', 'login'], true)) require_csrf();

switch ($action) {
    case 'register':
        require_method('POST');
        $name = required_text($data, 'full_name', 120, 'Name');
        if (isset($data['role']) && $data['role'] !== 'adopter') {
            respond(['error' => 'New accounts use the standard user account type.'], 422);
        }
        $role = 'adopter';
        $email = strtolower(clean((string)($data['email'] ?? '')));
        $password = (string)($data['password'] ?? '');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 150) {
            respond(['error' => 'Enter a valid email address.'], 422);
        }
        if (strlen($password) < 8 || strlen($password) > 200) {
            respond(['error' => 'Password must be between 8 and 200 characters.'], 422);
        }
        if (!hash_equals($password, (string)($data['confirm_password'] ?? ''))) {
            respond(['error' => 'Password confirmation does not match.'], 422);
        }
        if (!application_boolean($data, 'terms_accepted', 'Terms and Conditions')) {
            respond(['error' => 'You must accept the Terms and Conditions to create an account.'], 422);
        }
        $phone = required_text($data, 'phone', 30, 'Contact number');
        if (!preg_match('/^\+\d{1,4}(?:[\s().-]*\d){4,14}$/', $phone)) {
            respond(['error' => 'Enter a valid contact number, including its country code.'], 422);
        }
        $address = clean((string)($data['address'] ?? ''));
        $pdo = db();
        $ipHash = verification_ip_hash();
        $ipLimit = $pdo->prepare(
            "SELECT COUNT(*) FROM email_verifications
             WHERE request_ip_hash=? AND created_at >= NOW() - INTERVAL '15 minutes'"
        );
        $ipLimit->execute([$ipHash]);
        if ((int)$ipLimit->fetchColumn() >= 10) {
            respond(['error' => 'Too many verification requests. Please try again later.'], 429);
        }
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare(
                "INSERT INTO users (
                    full_name,email,password_hash,phone,address,terms_accepted,terms_accepted_at,
                    role,is_active,is_verified
                 ) VALUES (?,?,?,?,?,TRUE,NOW(),?,FALSE,FALSE) RETURNING id"
            );
            $stmt->execute([
                $name, $email, password_hash($password, PASSWORD_DEFAULT),
                $phone, $address, $role,
            ]);
            $id = (int)$stmt->fetchColumn();
            $code = issue_email_verification($pdo, $id, $email, 'registration', $ipHash);
            if (!send_email_verification($email, $name, $code)) {
                $pdo->rollBack();
                respond(['error' => 'Email verification delivery is not configured. Please contact the system administrator.'], 503);
            }
            log_activity($id, 'REGISTER', 'Verification email sent');
            $pdo->commit();
        } catch (PDOException $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            if ($e->getCode() === '23505') respond(['error' => 'That email is already registered.'], 409);
            throw $e;
        }
        respond([
            'message' => 'A verification code has been sent to your email address.',
            'resend_after_seconds' => 60,
        ], 201);

    case 'login':
        require_method('POST');
        $email = strtolower(clean((string)($data['email'] ?? '')));
        $stmt = db()->prepare('SELECT * FROM users WHERE email = ?');
        $stmt->execute([$email]);
        $user = $stmt->fetch();
        if (!$user || !password_verify((string)($data['password'] ?? ''), $user['password_hash'])) {
            respond(['error' => 'Invalid email or password.'], 401);
        }
        if (!filter_var($user['is_verified'], FILTER_VALIDATE_BOOLEAN)) {
            respond(['error' => 'Verify your email address before signing in.'], 403);
        }
        if (!$user['is_active']) respond(['error' => 'This account has been deactivated.'], 403);
        session_regenerate_id(true);
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        $_SESSION['user'] = json_user($user);
        $_SESSION['auth_version'] = (int)$user['auth_version'];
        log_activity((int)$user['id'], 'LOGIN', $email);
        respond(['user' => $_SESSION['user'], 'csrf_token' => $_SESSION['csrf_token']]);

    case 'password-reset-request':
        require_method('POST');
        $email = strtolower(clean((string)($data['email'] ?? '')));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 150) {
            respond(['error' => 'Enter a valid email address.'], 422);
        }

        $pdo = db();
        $emailHash = hash('sha256', $email);
        $ipHash = verification_ip_hash();
        $genericResponse = [
            'message' => 'If an account exists for this email, a verification code has been sent.',
            'resend_after_seconds' => 60,
        ];
        $pdo->exec("DELETE FROM password_reset_tokens WHERE created_at < NOW() - INTERVAL '30 days'");

        $ipLimit = $pdo->prepare(
            "SELECT COUNT(*) FROM password_reset_tokens
             WHERE request_ip_hash=? AND created_at >= NOW() - INTERVAL '15 minutes'"
        );
        $ipLimit->execute([$ipHash]);
        $emailLimit = $pdo->prepare(
            "SELECT COUNT(*) FROM password_reset_tokens
             WHERE request_email_hash=? AND created_at >= NOW() - INTERVAL '1 day'"
        );
        $emailLimit->execute([$emailHash]);
        if ((int)$ipLimit->fetchColumn() >= 10 || (int)$emailLimit->fetchColumn() >= 5) {
            respond($genericResponse);
        }

        $pdo->beginTransaction();
        $userStmt = $pdo->prepare(
            'SELECT id,full_name,email FROM users WHERE lower(email)=? AND is_verified=TRUE ORDER BY id LIMIT 1 FOR UPDATE'
        );
        $userStmt->execute([$email]);
        $user = $userStmt->fetch();

        $cooldownStmt = $pdo->prepare(
            "SELECT 1 FROM password_reset_tokens
             WHERE request_email_hash=? AND consumed_at IS NULL AND invalidated_at IS NULL
               AND resend_available_at > NOW()
             ORDER BY id DESC LIMIT 1 FOR UPDATE"
        );
        $cooldownStmt->execute([$emailHash]);
        if ($cooldownStmt->fetchColumn()) {
            $pdo->commit();
            respond($genericResponse);
        }

        $code = $user ? (string)random_int(100000, 999999) : null;
        if ($user) {
            $pdo->prepare(
                'UPDATE password_reset_tokens SET invalidated_at=NOW()
                 WHERE user_id=? AND consumed_at IS NULL AND invalidated_at IS NULL'
            )->execute([$user['id']]);
        } else {
            $pdo->prepare(
                'UPDATE password_reset_tokens SET invalidated_at=NOW()
                 WHERE request_email_hash=? AND consumed_at IS NULL AND invalidated_at IS NULL'
            )->execute([$emailHash]);
        }
        $insert = $pdo->prepare(
            "INSERT INTO password_reset_tokens
                (user_id,request_email_hash,verification_code_hash,expires_at,resend_available_at,request_ip_hash)
             VALUES (?,?,?,NOW() + INTERVAL '5 minutes',NOW() + INTERVAL '60 seconds',?) RETURNING id"
        );
        $insert->execute([
            $user ? (int)$user['id'] : null,
            $emailHash,
            $code === null ? null : password_hash($code, PASSWORD_DEFAULT),
            $ipHash,
        ]);
        $resetId = (int)$insert->fetchColumn();
        $pdo->commit();

        if ($user && !send_password_reset_email($email, $user['full_name'], $code)) {
            $pdo->prepare('UPDATE password_reset_tokens SET invalidated_at=NOW() WHERE id=?')
                ->execute([$resetId]);
        }
        respond($genericResponse);

    case 'password-reset-verify':
        require_method('POST');
        $email = strtolower(clean((string)($data['email'] ?? '')));
        $code = trim((string)($data['code'] ?? ''));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || !preg_match('/^\d{6}$/', $code)) {
            respond(['error' => 'Invalid or expired verification code.'], 422);
        }

        $pdo = db();
        $pdo->beginTransaction();
        $verificationStmt = $pdo->prepare(
            "SELECT * FROM password_reset_tokens
             WHERE request_email_hash=? AND user_id IS NOT NULL AND verification_code_hash IS NOT NULL
               AND verified_at IS NULL AND consumed_at IS NULL AND invalidated_at IS NULL
             ORDER BY id DESC LIMIT 1 FOR UPDATE"
        );
        $verificationStmt->execute([hash('sha256', $email)]);
        $verification = $verificationStmt->fetch();
        if (!$verification) {
            $pdo->rollBack();
            respond(['error' => 'Invalid or expired verification code.'], 422);
        }
        if ((int)$verification['attempts'] >= 5) {
            $pdo->prepare('UPDATE password_reset_tokens SET invalidated_at=NOW() WHERE id=?')
                ->execute([$verification['id']]);
            $pdo->commit();
            respond(['error' => 'Too many incorrect attempts. Request a new code.'], 429);
        }
        $expiryStmt = $pdo->prepare(
            'SELECT CASE WHEN expires_at <= NOW() THEN 1 ELSE 0 END FROM password_reset_tokens WHERE id=?'
        );
        $expiryStmt->execute([$verification['id']]);
        if ((int)$expiryStmt->fetchColumn() === 1) {
            $pdo->prepare('UPDATE password_reset_tokens SET invalidated_at=NOW() WHERE id=?')
                ->execute([$verification['id']]);
            $pdo->commit();
            respond(['error' => 'Invalid or expired verification code.'], 422);
        }
        if (!password_verify($code, $verification['verification_code_hash'])) {
            $attempts = (int)$verification['attempts'] + 1;
            $pdo->prepare(
                'UPDATE password_reset_tokens
                 SET attempts=?,invalidated_at=CASE WHEN ? >= 5 THEN NOW() ELSE invalidated_at END
                 WHERE id=?'
            )->execute([$attempts, $attempts, $verification['id']]);
            $pdo->commit();
            respond(
                ['error' => $attempts >= 5
                    ? 'Too many incorrect attempts. Request a new code.'
                    : 'Invalid or expired verification code.'],
                $attempts >= 5 ? 429 : 422
            );
        }

        $resetToken = bin2hex(random_bytes(32));
        $pdo->prepare(
            "UPDATE password_reset_tokens
             SET verified_at=NOW(),reset_token_hash=?,expires_at=NOW() + INTERVAL '10 minutes'
             WHERE id=?"
        )->execute([hash('sha256', $resetToken), $verification['id']]);
        $pdo->commit();
        respond(['message' => 'Verification code accepted.', 'reset_token' => $resetToken]);

    case 'password-reset-complete':
        require_method('POST');
        $email = strtolower(clean((string)($data['email'] ?? '')));
        $resetToken = (string)($data['reset_token'] ?? '');
        $newPassword = (string)($data['new_password'] ?? '');
        $confirmPassword = (string)($data['confirm_password'] ?? '');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || !preg_match('/^[a-f0-9]{64}$/', $resetToken)) {
            respond(['error' => 'The password reset session is invalid or expired.'], 422);
        }
        if ($newPassword === '' || $confirmPassword === '') {
            respond(['error' => 'Enter and confirm your new password.'], 422);
        }
        if (!hash_equals($newPassword, $confirmPassword)) {
            respond(['error' => 'Passwords do not match.'], 422);
        }
        if (strlen($newPassword) < 8 || strlen($newPassword) > 200 ||
            !preg_match('/[a-z]/', $newPassword) || !preg_match('/[A-Z]/', $newPassword) ||
            !preg_match('/\d/', $newPassword) || !preg_match('/[^a-zA-Z0-9]/', $newPassword)) {
            respond(['error' => 'Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.'], 422);
        }

        $pdo = db();
        $pdo->beginTransaction();
        $resetStmt = $pdo->prepare(
            "SELECT pr.id,pr.user_id,u.password_hash,u.full_name,u.email
             FROM password_reset_tokens pr
             JOIN users u ON u.id=pr.user_id
             WHERE pr.request_email_hash=? AND pr.reset_token_hash=?
               AND pr.verified_at IS NOT NULL AND pr.consumed_at IS NULL
               AND pr.invalidated_at IS NULL AND pr.expires_at > NOW()
             FOR UPDATE OF pr,u"
        );
        $resetStmt->execute([hash('sha256', $email), hash('sha256', $resetToken)]);
        $reset = $resetStmt->fetch();
        if (!$reset) {
            $pdo->rollBack();
            respond(['error' => 'The password reset session is invalid or expired.'], 422);
        }
        if (password_verify($newPassword, $reset['password_hash'])) {
            $pdo->rollBack();
            respond(['error' => 'Choose a password different from your current password.'], 422);
        }

        $pdo->prepare('UPDATE users SET password_hash=?,auth_version=auth_version+1 WHERE id=?')
            ->execute([password_hash($newPassword, PASSWORD_DEFAULT), $reset['user_id']]);
        $pdo->prepare(
            "UPDATE password_reset_tokens
             SET consumed_at=CASE WHEN id=? THEN NOW() ELSE consumed_at END,
                 invalidated_at=CASE WHEN id<>? THEN NOW() ELSE invalidated_at END
             WHERE user_id=? AND consumed_at IS NULL AND invalidated_at IS NULL"
        )->execute([$reset['id'], $reset['id'], $reset['user_id']]);
        log_activity((int)$reset['user_id'], 'PASSWORD_RESET');
        $pdo->commit();

        send_password_reset_email($reset['email'], $reset['full_name']);
        respond(['message' => 'Your password has been reset successfully.']);

    case 'email-change-request':
        require_method('POST');
        $sessionUser = require_login();
        $email = strtolower(clean((string)($data['email'] ?? '')));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 150) {
            respond(['error' => 'Enter a valid email address.'], 422);
        }
        if ($email === strtolower((string)$sessionUser['email'])) {
            respond(['error' => 'Choose an email address different from your current one.'], 422);
        }
        $pdo = db();
        $pdo->beginTransaction();
        $accountStmt = $pdo->prepare('SELECT * FROM users WHERE id=? FOR UPDATE');
        $accountStmt->execute([$sessionUser['id']]);
        $account = $accountStmt->fetch();
        if (!$account || !filter_var($account['is_verified'], FILTER_VALIDATE_BOOLEAN)) {
            $pdo->rollBack();
            respond(['error' => 'Verify your account before changing its email address.'], 403);
        }
        $duplicateStmt = $pdo->prepare('SELECT 1 FROM users WHERE lower(email)=? AND id<>? LIMIT 1');
        $duplicateStmt->execute([$email, $account['id']]);
        if ($duplicateStmt->fetchColumn()) {
            $pdo->rollBack();
            respond(['error' => 'That email address is already registered.'], 409);
        }
        $ipHash = verification_ip_hash();
        if (!verification_rate_available($pdo, (int)$account['id'], $ipHash)) {
            $pdo->rollBack();
            respond(['error' => 'Too many verification requests. Please try again later.'], 429);
        }
        $latestRequestStmt = $pdo->prepare(
            "SELECT id FROM email_verifications
             WHERE user_id=? AND purpose='email_change' AND recipient_email=?
             ORDER BY id DESC LIMIT 1 FOR UPDATE"
        );
        $latestRequestStmt->execute([$account['id'], $email]);
        $latestRequestId = $latestRequestStmt->fetchColumn();
        if ($latestRequestId) {
            $cooldownStmt = $pdo->prepare(
                'SELECT 1 FROM email_verifications WHERE id=? AND resend_available_at > NOW()'
            );
            $cooldownStmt->execute([$latestRequestId]);
            if ($cooldownStmt->fetchColumn()) {
                $pdo->rollBack();
                respond(['error' => 'Wait before requesting another verification code.'], 429);
            }
        }
        $code = issue_email_verification($pdo, (int)$account['id'], $email, 'email_change', $ipHash);
        if (!send_email_verification($email, $account['full_name'], $code, 'email_change')) {
            $pdo->rollBack();
            respond(['error' => 'Email verification delivery is not configured. Please contact the system administrator.'], 503);
        }
        log_activity((int)$account['id'], 'EMAIL_CHANGE_REQUESTED');
        $pdo->commit();
        respond([
            'message' => 'A verification code has been sent to the new email address.',
            'resend_after_seconds' => 60,
        ], 201);

    case 'email-verification':
        require_method('POST');
        $email = strtolower(clean((string)($data['email'] ?? '')));
        $code = trim((string)($data['code'] ?? ''));
        $purpose = clean((string)($data['purpose'] ?? 'registration'));
        if (!in_array($purpose, ['registration','email_change'], true) ||
            !filter_var($email, FILTER_VALIDATE_EMAIL) || !preg_match('/^\d{6}$/', $code)) {
            respond(['error' => 'Enter a valid email address and 6-digit code.'], 422);
        }
        $sessionUser = $purpose === 'email_change' ? require_login() : null;
        $pdo = db();
        $pdo->beginTransaction();
        if ($purpose === 'registration') {
            $userStmt = $pdo->prepare('SELECT * FROM users WHERE email=? FOR UPDATE');
            $userStmt->execute([$email]);
        } else {
            $userStmt = $pdo->prepare('SELECT * FROM users WHERE id=? FOR UPDATE');
            $userStmt->execute([$sessionUser['id']]);
        }
        $user = $userStmt->fetch();
        $isVerified = $user && filter_var($user['is_verified'], FILTER_VALIDATE_BOOLEAN);
        if (!$user || ($purpose === 'registration' && $isVerified) ||
            ($purpose === 'email_change' && (!$isVerified || !filter_var($user['is_active'], FILTER_VALIDATE_BOOLEAN)))) {
            $pdo->rollBack();
            respond(['error' => 'The verification code is invalid or expired.'], 422);
        }
        $verificationStmt = $pdo->prepare(
            "SELECT * FROM email_verifications
             WHERE user_id=? AND recipient_email=? AND purpose=?
               AND verified_at IS NULL AND invalidated_at IS NULL
             ORDER BY id DESC LIMIT 1 FOR UPDATE"
        );
        $verificationStmt->execute([$user['id'], $email, $purpose]);
        $verification = $verificationStmt->fetch();
        if (!$verification) {
            $pdo->rollBack();
            respond(['error' => 'The verification code is invalid or expired.'], 422);
        }
        $expiredStmt = $pdo->prepare(
            'SELECT CASE WHEN expires_at <= NOW() THEN 1 ELSE 0 END FROM email_verifications WHERE id=?'
        );
        $expiredStmt->execute([$verification['id']]);
        if ((int)$expiredStmt->fetchColumn() === 1) {
            $pdo->prepare('UPDATE email_verifications SET invalidated_at=NOW() WHERE id=?')
                ->execute([$verification['id']]);
            $pdo->commit();
            respond(['error' => 'The verification code has expired. Request a new code.'], 410);
        }
        if ((int)$verification['attempts'] >= 5) {
            $pdo->rollBack();
            respond(['error' => 'Too many incorrect attempts. Request a new code.'], 429);
        }
        if (!password_verify($code, $verification['verification_code_hash'])) {
            $attempts = (int)$verification['attempts'] + 1;
            $pdo->prepare(
                'UPDATE email_verifications SET attempts=?,invalidated_at=CASE WHEN ? >= 5 THEN NOW() ELSE invalidated_at END WHERE id=?'
            )->execute([$attempts, $attempts, $verification['id']]);
            $pdo->commit();
            respond(
                ['error' => $attempts >= 5
                    ? 'Too many incorrect attempts. Request a new code.'
                    : 'The verification code is incorrect.'],
                $attempts >= 5 ? 429 : 422
            );
        }
        if ($purpose === 'registration') {
            $pdo->prepare(
                'UPDATE users SET is_verified=TRUE,email_verified_at=NOW(),is_active=TRUE WHERE id=?'
            )->execute([$user['id']]);
            log_activity((int)$user['id'], 'EMAIL_VERIFIED');
        } else {
            $duplicateStmt = $pdo->prepare('SELECT 1 FROM users WHERE lower(email)=? AND id<>? LIMIT 1');
            $duplicateStmt->execute([$email, $user['id']]);
            if ($duplicateStmt->fetchColumn()) {
                $pdo->prepare('UPDATE email_verifications SET invalidated_at=NOW() WHERE id=?')
                    ->execute([$verification['id']]);
                $pdo->commit();
                respond(['error' => 'That email address is already registered. Request a new address.'], 409);
            }
            try {
                $pdo->prepare('UPDATE users SET email=?,email_verified_at=NOW() WHERE id=?')
                    ->execute([$email, $user['id']]);
            } catch (PDOException $e) {
                if ($e->getCode() !== '23505') throw $e;
                $pdo->rollBack();
                $pdo->prepare('UPDATE email_verifications SET invalidated_at=NOW() WHERE id=?')
                    ->execute([$verification['id']]);
                respond(['error' => 'That email address is already registered. Request a new address.'], 409);
            }
            log_activity((int)$user['id'], 'EMAIL_CHANGED');
        }
        $pdo->prepare('UPDATE email_verifications SET verified_at=NOW() WHERE id=?')
            ->execute([$verification['id']]);
        $pdo->commit();
        if ($purpose === 'email_change') {
            $_SESSION['user']['email'] = $email;
            $user['email'] = $email;
            respond(['message' => 'Email address updated and verified.', 'user' => json_user($user)]);
        }
        respond(['message' => 'Email successfully verified! Your account is now active.']);

    case 'email-verification-resend':
        require_method('POST');
        $email = strtolower(clean((string)($data['email'] ?? '')));
        $purpose = clean((string)($data['purpose'] ?? 'registration'));
        if (!in_array($purpose, ['registration','email_change'], true) ||
            !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            respond(['error' => 'Enter a valid email address.'], 422);
        }
        $sessionUser = $purpose === 'email_change' ? require_login() : null;
        $pdo = db();
        $ipHash = verification_ip_hash();
        $ipLimit = $pdo->prepare(
            "SELECT COUNT(*) FROM email_verifications
             WHERE request_ip_hash=? AND created_at >= NOW() - INTERVAL '15 minutes'"
        );
        $ipLimit->execute([$ipHash]);
        if ((int)$ipLimit->fetchColumn() >= 10) {
            respond(['error' => 'Too many verification requests. Please try again later.'], 429);
        }
        $pdo->beginTransaction();
        if ($purpose === 'registration') {
            $userStmt = $pdo->prepare('SELECT * FROM users WHERE email=? FOR UPDATE');
            $userStmt->execute([$email]);
        } else {
            $userStmt = $pdo->prepare('SELECT * FROM users WHERE id=? FOR UPDATE');
            $userStmt->execute([$sessionUser['id']]);
        }
        $user = $userStmt->fetch();
        $isVerified = $user && filter_var($user['is_verified'], FILTER_VALIDATE_BOOLEAN);
        if (!$user || ($purpose === 'registration' && $isVerified) ||
            ($purpose === 'email_change' && (!$isVerified || !filter_var($user['is_active'], FILTER_VALIDATE_BOOLEAN)))) {
            $pdo->commit();
            respond([
                'message' => $purpose === 'registration'
                    ? 'If the account is awaiting verification, a new code has been sent.'
                    : 'If the email change is still pending, a new code has been sent.',
                'resend_after_seconds' => 60,
            ]);
        }
        $latestStmt = $pdo->prepare(
            'SELECT id,verified_at FROM email_verifications
             WHERE user_id=? AND recipient_email=? AND purpose=?
             ORDER BY id DESC LIMIT 1 FOR UPDATE'
        );
        $latestStmt->execute([$user['id'], $email, $purpose]);
        $latest = $latestStmt->fetch();
        if (!$latest || $latest['verified_at'] !== null) {
            $pdo->commit();
            respond([
                'message' => $purpose === 'registration'
                    ? 'If the account is awaiting verification, a new code has been sent.'
                    : 'If the email change is still pending, a new code has been sent.',
                'resend_after_seconds' => 60,
            ]);
        }
        if ($latest) {
            $cooldownStmt = $pdo->prepare(
                'SELECT 1 FROM email_verifications WHERE id=? AND resend_available_at <= NOW()'
            );
            $cooldownStmt->execute([$latest['id']]);
            if (!$cooldownStmt->fetchColumn()) {
                $pdo->commit();
                respond([
                    'message' => $purpose === 'registration'
                        ? 'If the account is awaiting verification, a new code has been sent.'
                        : 'If the email change is still pending, a new code has been sent.',
                    'resend_after_seconds' => 60,
                ]);
            }
        }
        if (!verification_rate_available($pdo, (int)$user['id'], $ipHash)) {
            $pdo->commit();
            respond([
                'message' => $purpose === 'registration'
                    ? 'If the account is awaiting verification, a new code has been sent.'
                    : 'If the email change is still pending, a new code has been sent.',
                'resend_after_seconds' => 60,
            ]);
        }
        if ($purpose === 'email_change') {
            $duplicateStmt = $pdo->prepare('SELECT 1 FROM users WHERE lower(email)=? AND id<>? LIMIT 1');
            $duplicateStmt->execute([$email, $user['id']]);
            if ($duplicateStmt->fetchColumn()) {
                $pdo->commit();
                respond([
                    'message' => 'If the email change is still pending, a new code has been sent.',
                    'resend_after_seconds' => 60,
                ]);
            }
        }
        $code = issue_email_verification($pdo, (int)$user['id'], $email, $purpose, $ipHash);
        if (!send_email_verification($email, $user['full_name'], $code, $purpose)) {
            $pdo->rollBack();
            respond(['error' => 'Email verification delivery is not configured. Please contact the system administrator.'], 503);
        }
        $pdo->commit();
        respond([
            'message' => $purpose === 'registration'
                ? 'If the account is awaiting verification, a new code has been sent.'
                : 'If the email change is still pending, a new code has been sent.',
            'resend_after_seconds' => 60,
        ]);

    case 'logout':
        require_method('POST');
        $user = current_user();
        if ($user) log_activity((int)$user['id'], 'LOGOUT');
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            setcookie(session_name(), '', [
                'expires' => time() - 42000,
                'path' => '/',
                'domain' => '',
                'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
                'httponly' => true,
                'samesite' => 'Lax',
            ]);
        }
        session_destroy();
        respond(['message' => 'Signed out.']);

    case 'me':
        require_method('GET');
        respond(['user' => current_user(), 'csrf_token' => $_SESSION['csrf_token']]);

    case 'profile':
        $user = require_login();
        if ($method === 'GET') {
            $stmt = db()->prepare('SELECT * FROM users WHERE id = ?');
            $stmt->execute([$user['id']]);
            respond(['user' => json_user($stmt->fetch())]);
        }
        require_method('PUT', 'POST');
        $name = required_text($data, 'full_name', 120, 'Name');
        $email = strtolower(clean((string)($data['email'] ?? '')));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 150) {
            respond(['error' => 'Enter a valid email address.'], 422);
        }
        if ($email !== strtolower((string)$user['email'])) {
            respond(['error' => 'Email addresses cannot be changed from profile settings.'], 422);
        }
        $phone = clean((string)($data['phone'] ?? ''));
        $address = clean((string)($data['address'] ?? ''));
        try {
            $stmt = db()->prepare('UPDATE users SET full_name=?, email=?, phone=?, address=? WHERE id=?');
            $stmt->execute([
                $name, $email, $phone, $address, $user['id'],
            ]);
        } catch (PDOException $e) {
            if ($e->getCode() === '23505') respond(['error' => 'That email is already registered.'], 409);
            throw $e;
        }
        $_SESSION['user']['full_name'] = $name;
        $_SESSION['user']['email'] = $email;
        log_activity((int)$user['id'], 'PROFILE_UPDATED');
        respond(['user' => $_SESSION['user']]);

    case 'password':
        require_method('POST');
        $user = require_login();
        $old = (string)($data['current_password'] ?? '');
        $new = (string)($data['new_password'] ?? '');
        $stmt = db()->prepare('SELECT password_hash FROM users WHERE id=?');
        $stmt->execute([$user['id']]);
        if (!password_verify($old, (string)$stmt->fetchColumn())) {
            respond(['error' => 'Current password is incorrect.'], 422);
        }
        if (strlen($new) < 8 || strlen($new) > 200) {
            respond(['error' => 'New password must be between 8 and 200 characters.'], 422);
        }
        $stmt = db()->prepare('UPDATE users SET password_hash=? WHERE id=?');
        $stmt->execute([password_hash($new, PASSWORD_DEFAULT), $user['id']]);
        log_activity((int)$user['id'], 'PASSWORD_UPDATED');
        respond(['message' => 'Password updated.']);

    case 'pets':
        if ($method === 'GET') {
            $where = [];
            $params = [];
            $paginationRequested = isset($_GET['page']) || isset($_GET['per_page']);
            $viewer = current_user();
            if (!empty($_GET['all'])) {
                if (!$viewer || !is_staff_user($viewer)) respond(['error' => 'Please log in first.'], 401);
            }
            $where[] = 'p.deleted_at IS NULL';
            $where[] = "p.review_status = 'Approved'";
            if ($viewer && is_staff_user($viewer) && !empty($_GET['all'])) {
                [$branchClause, $branchParams] = branch_scope_sql($viewer, 'p.branch_id');
                if ($branchClause !== '') {
                    $where[] = $branchClause;
                    array_push($params, ...$branchParams);
                }
            } else {
                $where[] = 'b.is_active=TRUE';
            }
            if (!empty($_GET['status'])) { $where[] = 'p.status = ?'; $params[] = clean((string)$_GET['status']); }
            elseif (empty($_GET['all'])) { $where[] = "p.status = 'Available'"; }
            foreach (['type' => 'p.type', 'size' => 'p.size', 'gender' => 'p.gender'] as $key => $column) {
                if (!empty($_GET[$key])) { $where[] = "$column = ?"; $params[] = clean((string)$_GET[$key]); }
            }
            if (!empty($_GET['search'])) {
                $where[] = '(p.name ILIKE ? OR p.breed ILIKE ? OR p.type ILIKE ?)';
                $term = '%' . clean((string)$_GET['search']) . '%';
                array_push($params, $term, $term, $term);
            }
            if (isset($_GET['branch_id']) && $_GET['branch_id'] !== '') {
                if (!is_string($_GET['branch_id'])) respond(['error' => 'Choose a valid branch.'], 422);
                $branchId = valid_id($_GET['branch_id']);
                $activeBranch = db()->prepare('SELECT 1 FROM branches WHERE id=? AND is_active=TRUE');
                $activeBranch->execute([$branchId]);
                if (!$activeBranch->fetchColumn()) respond(['error' => 'Choose an active branch.'], 422);
                $where[] = 'p.branch_id=?';
                $params[] = $branchId;
            }
            if (isset($_GET['age'])) {
                $age = clean((string)$_GET['age']);
                if ($age === 'young') $where[] = 'p.age_months < 12';
                elseif ($age === 'adult') $where[] = 'p.age_months BETWEEN 12 AND 83';
                elseif ($age === 'senior') $where[] = 'p.age_months >= 84';
            }
            $sortValue = $_GET['sort'] ?? 'newest';
            if (!is_string($sortValue)) respond(['error' => 'Choose a valid pet sort order.'], 422);
            $sort = clean($sortValue);
            $sortOptions = [
                'newest' => 'p.created_at DESC,p.id DESC',
                'name' => 'p.name ASC,p.id ASC',
                'youngest' => 'p.age_months ASC,p.created_at DESC,p.id DESC',
            ];
            if (!isset($sortOptions[$sort])) respond(['error' => 'Choose a valid pet sort order.'], 422);

            $pagination = null;
            if ($paginationRequested) {
                $page = filter_var($_GET['page'] ?? 1, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
                $perPage = filter_var($_GET['per_page'] ?? 8, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 24]]);
                if ($page === false || $perPage === false) {
                    respond(['error' => 'Pet page must be positive and page size must be between 1 and 24.'], 422);
                }
                $countStmt = db()->prepare(
                    'SELECT COUNT(*) FROM pets p JOIN branches b ON b.id=p.branch_id WHERE ' . implode(' AND ', $where)
                );
                $countStmt->execute($params);
                $total = (int)$countStmt->fetchColumn();
                $totalPages = max(1, (int)ceil($total / $perPage));
                $page = min($page, $totalPages);
                $pagination = [
                    'page' => $page,
                    'per_page' => $perPage,
                    'total' => $total,
                    'total_pages' => $totalPages,
                ];
            }
            $sql = 'SELECT p.*,b.name AS branch_name,b.address AS branch_address,b.phone AS branch_phone,
                           b.latitude AS branch_latitude,b.longitude AS branch_longitude,
                           b.map_address AS branch_map_address
                    FROM pets p JOIN branches b ON b.id=p.branch_id';
            $sql .= ' WHERE ' . implode(' AND ', $where);
            $sql .= ' ORDER BY ' . $sortOptions[$sort];
            if ($pagination !== null) {
                $sql .= ' LIMIT ? OFFSET ?';
                $params[] = $pagination['per_page'];
                $params[] = ($pagination['page'] - 1) * $pagination['per_page'];
            }
            $stmt = db()->prepare($sql);
            $stmt->execute($params);
            $pets = $stmt->fetchAll();
            foreach ($pets as &$pet) {
                unset(
                    $pet['submission_owner_id'], $pet['created_by'], $pet['review_note'],
                    $pet['reviewed_by'], $pet['reviewed_at'], $pet['rehoming_reason'],
                    $pet['deleted_at'], $pet['deleted_by'], $pet['deletion_reason'],
                    $pet['deletion_reason_details']
                );
            }
            unset($pet);
            $response = ['pets' => $pets];
            if ($pagination !== null) $response['pagination'] = $pagination;
            respond($response);
        }

        $staff = require_role('staff', 'admin');
        if (in_array($method, ['POST'], true)) {
            $name = required_text($_POST, 'name', 80, 'Pet name');
            if (mb_strlen($name) < 2 || !preg_match('/\p{L}/u', $name)) {
                respond(['error' => 'Enter a pet name containing at least two characters and a letter.'], 422);
            }
            $type = clean((string)($_POST['type'] ?? ''));
            $gender = clean((string)($_POST['gender'] ?? ''));
            $size = clean((string)($_POST['size'] ?? ''));
            $age = filter_var($_POST['age_months'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 240]]);
            if (!in_array($type, ['Dog','Cat','Rabbit','Bird','Other'], true) ||
                !in_array($gender, ['Male','Female','Unknown'], true) || !in_array($size, ['Small','Medium','Large'], true) ||
                $age === false) respond(['error' => 'Check the pet type, age, gender, and size.'], 422);
            $breed = required_text($_POST, 'breed', 80, 'Breed');
            $description = required_text($_POST, 'description', 3000, 'Pet description');
            $health = required_text($_POST, 'health_info', 2000, 'Health information');
            if (mb_strlen($description) < 10) respond(['error' => 'Pet description must be at least 10 characters.'], 422);
            $photo = image_upload();
            if (!$photo) respond(['error' => 'A pet image is required.'], 422);
            $stmt = db()->prepare(
                'INSERT INTO pets (name,type,breed,age_months,gender,size,color,description,health_info,photo,status,created_by,branch_id)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id'
            );
            $status = clean((string)($_POST['status'] ?? 'Available'));
            if (!in_array($status, ['Available','Pending Adoption','Adopted','Unavailable'], true)) {
                respond(['error' => 'Choose a valid adoption status.'], 422);
            }
            $branchId = branch_id_from($_POST, $staff);
            $stmt->execute([
                $name, $type, $breed, $age, $gender, $size,
                clean((string)($_POST['color'] ?? '')), $description,
                $health, $photo, $status, $staff['id'], $branchId,
            ]);
            $id = (int)$stmt->fetchColumn();
            log_activity((int)$staff['id'], 'PET_CREATED', $name);
            respond(['message' => 'Pet profile created.', 'id' => $id], 201);
        }
        respond(['error' => 'Method not allowed.'], 405);

    case 'owner-pets':
        if ($method === 'GET') {
            $user = require_login();
            $scope = clean((string)($_GET['scope'] ?? ''));
            $canReview = in_array($user['role'], ['admin', 'branch_admin'], true);
            if ($canReview && $scope !== 'mine') {
                $reviewStatus = clean((string)($_GET['review_status'] ?? 'queue'));
                if (!in_array($reviewStatus, ['queue','resolved','Pending','Needs More Information','Resubmitted for Review','Approved','Rejected','all'], true)) {
                    respond(['error' => 'Choose a valid pet review status.'], 422);
                }
                $submissionId = isset($_GET['id']) ? valid_id($_GET['id']) : null;
                $sql = 'SELECT p.*,u.full_name AS owner_name,u.email AS owner_email,u.phone AS owner_phone,u.address AS owner_address
                        FROM pets p JOIN users u ON u.id=p.submission_owner_id
                        WHERE p.deleted_at IS NULL';
                $params = [];
                if ($user['role'] === 'branch_admin') {
                    [$branchClause, $branchParams] = branch_scope_sql($user, 'p.branch_id');
                    $sql .= " AND $branchClause";
                    array_push($params, ...$branchParams);
                }
                if ($submissionId !== null) {
                    $sql .= ' AND p.id=?';
                    $params[] = $submissionId;
                } elseif ($reviewStatus === 'queue') {
                    $sql .= " AND p.review_status IN ('Pending','Needs More Information','Resubmitted for Review')";
                } elseif ($reviewStatus === 'resolved') {
                    $sql .= " AND p.review_status IN ('Approved','Rejected')";
                } elseif ($reviewStatus !== 'all') {
                    $sql .= ' AND p.review_status=?';
                    $params[] = $reviewStatus;
                }
                $sql .= ' ORDER BY p.created_at DESC';
                $stmt = db()->prepare($sql);
                $stmt->execute($params);
            } else {
                $stmt = db()->prepare('SELECT p.* FROM pets p WHERE p.submission_owner_id=? AND p.deleted_at IS NULL ORDER BY p.created_at DESC');
                $stmt->execute([$user['id']]);
            }
            $pets = $stmt->fetchAll();
            if ($canReview && $scope !== 'mine') {
                foreach ($pets as &$pet) {
                    unset($pet['deleted_at'], $pet['deleted_by'], $pet['deletion_reason'], $pet['deletion_reason_details']);
                    $photos = db()->prepare('SELECT photo FROM pet_photos WHERE pet_id=? ORDER BY sort_order,id');
                    $photos->execute([$pet['id']]);
                    $pet['photos'] = array_column($photos->fetchAll(), 'photo');
                    $pet['history'] = pet_submission_history((int)$pet['id']);
                }
                unset($pet);
            } else {
                foreach ($pets as &$pet) {
                    unset(
                        $pet['submission_owner_id'], $pet['reviewed_by'],
                        $pet['deleted_at'], $pet['deleted_by'], $pet['deletion_reason'],
                        $pet['deletion_reason_details']
                    );
                    $photos = db()->prepare('SELECT photo FROM pet_photos WHERE pet_id=? ORDER BY sort_order,id');
                    $photos->execute([$pet['id']]);
                    $pet['photos'] = array_column($photos->fetchAll(), 'photo');
                    $pet['history'] = pet_submission_history((int)$pet['id']);
                }
                unset($pet);
            }
            respond(['pets' => $pets]);
        }

        require_method('POST');
        $owner = require_role('adopter');
        $name = required_text($_POST, 'name', 80, 'Pet name');
        $type = clean((string)($_POST['type'] ?? ''));
        $gender = clean((string)($_POST['gender'] ?? ''));
        $size = clean((string)($_POST['size'] ?? ''));
        $age = filter_var($_POST['age_months'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 240]]);
        $vaccinated = clean((string)($_POST['vaccination_status'] ?? 'Unknown'));
        $neutered = clean((string)($_POST['neutered_status'] ?? 'Unknown'));
        $description = required_text($_POST, 'description', 3000, 'Pet description');
        $health = required_text($_POST, 'health_info', 2000, 'Health condition');
        $reason = required_text($_POST, 'rehoming_reason', 2000, 'Reason for rehoming');
        if (mb_strlen($name) < 2 || !preg_match('/\p{L}/u', $name)) {
            respond(['error' => 'Enter a pet name containing at least two characters and a letter.'], 422);
        }
        $breed = required_text($_POST, 'breed', 80, 'Breed');
        $branchId = branch_id_from($_POST, ['role' => 'admin'], false) ?? default_active_branch_id();
        if (!in_array($type, ['Dog','Cat','Rabbit','Bird','Other'], true) ||
            !in_array($gender, ['Male','Female'], true) || !in_array($size, ['Small','Medium','Large'], true) ||
            !in_array($vaccinated, ['Yes','No','Unknown'], true) ||
            !in_array($neutered, ['Yes','No','Unknown'], true) || $age === false) {
            respond(['error' => 'Check the pet type, age, gender, size, and care statuses.'], 422);
        }
        $uploads = validate_owner_pet_photos();
        $movedFiles = [];
        try {
            $pdo = db();
            $pdo->beginTransaction();
            $stmt = $pdo->prepare(
                "INSERT INTO pets (
                    name,type,breed,age_months,gender,size,color,description,health_info,
                    vaccination_status,neutered_status,rehoming_reason,photo,status,
                    submission_owner_id,created_by,review_status,branch_id
                 ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'Pending Adoption',?,?, 'Pending',?) RETURNING id"
            );
            $photoPaths = [];
            foreach ($uploads as $upload) {
                $photoPaths[] = store_owner_pet_photo($upload);
                $movedFiles[] = __DIR__ . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, end($photoPaths));
            }
            $stmt->execute([
                $name, $type, $breed, $age, $gender, $size,
                clean((string)($_POST['color'] ?? '')), $description, $health, $vaccinated,
                $neutered, $reason, $photoPaths[0], $owner['id'], $owner['id'], $branchId,
            ]);
            $petId = (int)$stmt->fetchColumn();
            $photoStmt = $pdo->prepare('INSERT INTO pet_photos (pet_id,branch_id,photo,sort_order) VALUES (?,?,?,?)');
            foreach ($photoPaths as $index => $photo) $photoStmt->execute([$petId, $branchId, $photo, $index]);
            $initialSnapshot = [
                'name' => $name, 'type' => $type, 'breed' => clean((string)($_POST['breed'] ?? '')),
                'age_months' => $age, 'gender' => $gender, 'size' => $size,
                'color' => clean((string)($_POST['color'] ?? '')), 'description' => $description,
                'health_info' => $health, 'vaccination_status' => $vaccinated,
                'neutered_status' => $neutered, 'rehoming_reason' => $reason,
            ];
            $historyStmt = $pdo->prepare(
                "INSERT INTO pet_submission_history (pet_id,branch_id,to_status,changed_by,public_note,details)
                 VALUES (?,?,'Pending',?,'Pet submission received.',?::jsonb) RETURNING id"
            );
            $historyStmt->execute([$petId, $branchId, $owner['id'], json_encode(['current' => $initialSnapshot], JSON_UNESCAPED_UNICODE)]);
            $historyId = (int)$historyStmt->fetchColumn();
            $attachmentStmt = $pdo->prepare(
                'INSERT INTO pet_submission_attachments
                    (pet_id,branch_id,history_id,uploaded_by,attachment_type,photo_path,original_name,mime_type,size_bytes)
                 VALUES (?,?,?, ?,\'photo\',?,?,?,?)'
            );
            foreach ($photoPaths as $index => $photoPath) {
                $attachmentStmt->execute([
                    $petId, $branchId, $historyId, $owner['id'], $photoPath, $uploads[$index]['original_name'],
                    $uploads[$index]['mime_type'], $uploads[$index]['size_bytes'],
                ]);
            }
            $adminIds = $pdo->query("SELECT id FROM users WHERE role='admin' AND is_active=TRUE")->fetchAll(PDO::FETCH_COLUMN);
            create_pet_submission_notification(
                $pdo, (int)$owner['id'], $petId, 'rehoming_submission_received',
                'Pet submission received', 'Your pet submission is waiting for administrative review.',
                "rehoming-submitted-owner-$historyId"
            );
            foreach ($adminIds as $adminId) {
                create_pet_submission_notification(
                    $pdo, (int)$adminId, $petId, 'rehoming_submission_received',
                    'New pet submission', "A new rehoming submission for $name is waiting for review.",
                    "rehoming-submitted-admin-$historyId"
                );
            }
            log_activity((int)$owner['id'], 'PET_SUBMITTED_FOR_REHOME', "Pet #$petId");
            $pdo->commit();
        } catch (PDOException $e) {
            if (db()->inTransaction()) db()->rollBack();
            foreach ($movedFiles as $path) if (is_file($path)) unlink($path);
            if ($e->getCode() === '23505') {
                respond(['error' => 'A pet with this name and type is already awaiting or approved for rehoming.'], 409);
            }
            throw $e;
        } catch (Throwable $e) {
            if (db()->inTransaction()) db()->rollBack();
            foreach ($movedFiles as $path) if (is_file($path)) unlink($path);
            throw $e;
        }
        respond(['message' => 'Your pet submission is pending admin review.', 'id' => $petId], 201);

    case 'owner-pet':
        $id = valid_id($_GET['id'] ?? $data['id'] ?? null);
        if ($method === 'GET') {
            $user = require_login();
            $stmt = db()->prepare(
                'SELECT p.*,b.name AS branch_name,b.address AS branch_address,b.phone AS branch_phone,
                        b.latitude AS branch_latitude,b.longitude AS branch_longitude,
                        b.map_address AS branch_map_address,b.is_active AS branch_is_active
                 FROM pets p JOIN branches b ON b.id=p.branch_id
                 WHERE p.id=? AND p.deleted_at IS NULL'
            );
            $stmt->execute([$id]);
            $pet = $stmt->fetch();
            if (!$pet || ($user['role'] !== 'admin' && (int)$pet['submission_owner_id'] !== (int)$user['id'])) {
                respond(['error' => 'Pet submission not found.'], 404);
            }
            unset($pet['deleted_at'], $pet['deleted_by'], $pet['deletion_reason'], $pet['deletion_reason_details']);
            $photos = db()->prepare('SELECT photo FROM pet_photos WHERE pet_id=? ORDER BY sort_order,id');
            $photos->execute([$id]);
            $pet['photos'] = array_column($photos->fetchAll(), 'photo');
            respond(['pet' => $pet, 'history' => pet_submission_history($id)]);
        }
        require_method('PUT', 'POST');
        $user = require_login();
        db()->beginTransaction();
        $stmt = db()->prepare('SELECT * FROM pets WHERE id=? AND submission_owner_id=? AND deleted_at IS NULL FOR UPDATE');
        $stmt->execute([$id, $user['id']]);
        $existing = $stmt->fetch();
        if (!$existing) {
            db()->rollBack();
            respond(['error' => 'Pet submission not found.'], 404);
        }
        if ($existing['status'] === 'Adopted') {
            db()->rollBack();
            respond(['error' => 'Adopted pet records cannot be edited.'], 409);
        }
        if (in_array($existing['review_status'], ['Needs More Information','Resubmitted for Review'], true)) {
            db()->rollBack();
            respond(['error' => $existing['review_status'] === 'Needs More Information'
                ? 'Use Add Requested Information to respond to the administrator.'
                : 'This submission is waiting for administrative review.'], 409);
        }
        $openApplications = db()->prepare("SELECT 1 FROM adoption_applications WHERE pet_id=? AND status IN ('Pending','Under Review','For Interview') LIMIT 1");
        $openApplications->execute([$id]);
        if ($openApplications->fetchColumn()) {
            db()->rollBack();
            respond(['error' => 'This pet has open adoption applications and cannot be edited until they are resolved.'], 409);
        }
        $payload = $method === 'POST' ? $_POST : $data;
        $name = required_text($payload, 'name', 80, 'Pet name');
        $type = clean((string)($payload['type'] ?? ''));
        $gender = clean((string)($payload['gender'] ?? ''));
        $size = clean((string)($payload['size'] ?? ''));
        $age = filter_var($payload['age_months'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 240]]);
        $vaccinated = clean((string)($payload['vaccination_status'] ?? 'Unknown'));
        $neutered = clean((string)($payload['neutered_status'] ?? 'Unknown'));
        $description = required_text($payload, 'description', 3000, 'Pet description');
        $health = required_text($payload, 'health_info', 2000, 'Health condition');
        $reason = required_text($payload, 'rehoming_reason', 2000, 'Reason for rehoming');
        if (!in_array($type, ['Dog','Cat','Rabbit','Bird','Other'], true) ||
            !in_array($gender, ['Male','Female'], true) || !in_array($size, ['Small','Medium','Large'], true) ||
            !in_array($vaccinated, ['Yes','No','Unknown'], true) ||
            !in_array($neutered, ['Yes','No','Unknown'], true) || $age === false) {
            respond(['error' => 'Check the pet type, age, gender, size, and care statuses.'], 422);
        }
        $previousSnapshot = submission_snapshot($existing);
        $updatedSnapshot = [
            'name' => $name, 'type' => $type, 'breed' => clean((string)($payload['breed'] ?? '')),
            'age_months' => $age, 'gender' => $gender, 'size' => $size,
            'color' => clean((string)($payload['color'] ?? '')), 'description' => $description,
            'health_info' => $health, 'vaccination_status' => $vaccinated,
            'neutered_status' => $neutered, 'rehoming_reason' => $reason,
        ];
        $uploads = validate_owner_pet_photos(false);
        $movedFiles = [];
        try {
            $photoPaths = [];
            foreach ($uploads as $upload) {
                $photoPaths[] = store_owner_pet_photo($upload);
                $movedFiles[] = __DIR__ . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, end($photoPaths));
            }
            if ($photoPaths) {
                $nextOrderStmt = db()->prepare('SELECT COALESCE(MAX(sort_order),-1)+1 FROM pet_photos WHERE pet_id=?');
                $nextOrderStmt->execute([$id]);
                $sortOrder = (int)$nextOrderStmt->fetchColumn();
                $photoStmt = db()->prepare('INSERT INTO pet_photos (pet_id,branch_id,photo,sort_order) VALUES (?,?,?,?)');
                foreach ($photoPaths as $photo) $photoStmt->execute([$id, $existing['branch_id'], $photo, $sortOrder++]);
            }
            $primaryPhoto = $photoPaths[0] ?? $existing['photo'];
            db()->prepare(
                "UPDATE pets SET name=?,type=?,breed=?,age_months=?,gender=?,size=?,color=?,description=?,
                 health_info=?,vaccination_status=?,neutered_status=?,rehoming_reason=?,photo=?,
                 status='Pending Adoption',review_status='Pending',review_note=NULL,reviewed_by=NULL,
                 reviewed_at=NULL,updated_at=NOW() WHERE id=?"
            )->execute([
                $name, $type, clean((string)($payload['breed'] ?? '')), $age, $gender, $size,
                clean((string)($payload['color'] ?? '')), $description, $health, $vaccinated, $neutered,
                $reason, $primaryPhoto, $id,
            ]);
            $historyStmt = db()->prepare(
                "INSERT INTO pet_submission_history (pet_id,branch_id,from_status,to_status,changed_by,public_note,details)
                 VALUES (?,?,?,'Pending',?,'Pet information updated and resubmitted for review.',?::jsonb)
                 RETURNING id"
            );
            $historyStmt->execute([
                $id, $existing['branch_id'], $existing['review_status'], $user['id'],
                json_encode(['previous' => $previousSnapshot, 'current' => $updatedSnapshot], JSON_UNESCAPED_UNICODE),
            ]);
            $historyId = (int)$historyStmt->fetchColumn();
            $attachmentStmt = db()->prepare(
                'INSERT INTO pet_submission_attachments
                    (pet_id,branch_id,history_id,uploaded_by,attachment_type,photo_path,original_name,mime_type,size_bytes)
                 VALUES (?,?,?, ?,\'photo\',?,?,?,?)'
            );
            foreach ($photoPaths as $index => $photoPath) {
                $attachmentStmt->execute([
                    $id, $existing['branch_id'], $historyId, $user['id'], $photoPath, $uploads[$index]['original_name'],
                    $uploads[$index]['mime_type'], $uploads[$index]['size_bytes'],
                ]);
            }
            $adminIds = db()->query("SELECT id FROM users WHERE role='admin' AND is_active=TRUE")->fetchAll(PDO::FETCH_COLUMN);
            foreach ($adminIds as $adminId) {
                create_pet_submission_notification(
                    db(), (int)$adminId, $id, 'rehoming_submission_updated',
                    'Pet submission updated', "$name was updated and is waiting for administrative review.",
                    "rehoming-edited-admin-$historyId"
                );
            }
            log_activity((int)$user['id'], 'PET_SUBMISSION_UPDATED', "Pet #$id");
            db()->commit();
        } catch (PDOException $e) {
            if (db()->inTransaction()) db()->rollBack();
            foreach ($movedFiles as $path) if (is_file($path)) unlink($path);
            if ($e->getCode() === '23505') {
                respond(['error' => 'A pet with this name and type is already awaiting or approved for rehoming.'], 409);
            }
            throw $e;
        } catch (Throwable $e) {
            if (db()->inTransaction()) db()->rollBack();
            foreach ($movedFiles as $path) if (is_file($path)) unlink($path);
            throw $e;
        }
        respond(['message' => 'Your pet information was updated and resubmitted for admin review.']);

    case 'owner-pet-response':
        require_method('POST');
        $user = require_login();
        $id = valid_id($_GET['id'] ?? $data['id'] ?? null);
        $responseMessage = required_text($_POST, 'response_message', 3000, 'Response');
        $photoUploads = validate_owner_pet_photos(false);
        $documentUploads = validate_submission_documents();
        $pdo = db();
        $pdo->beginTransaction();
        $stmt = $pdo->prepare('SELECT * FROM pets WHERE id=? AND submission_owner_id=? AND deleted_at IS NULL FOR UPDATE');
        $stmt->execute([$id, $user['id']]);
        $existing = $stmt->fetch();
        if (!$existing) {
            $pdo->rollBack();
            respond(['error' => 'Pet submission not found.'], 404);
        }
        if ($existing['review_status'] !== 'Needs More Information' || $existing['status'] === 'Adopted') {
            $pdo->rollBack();
            respond(['error' => 'This submission is not waiting for an information response.'], 409);
        }

        $name = required_text($_POST, 'name', 80, 'Pet name');
        $type = clean((string)($_POST['type'] ?? ''));
        $gender = clean((string)($_POST['gender'] ?? ''));
        $size = clean((string)($_POST['size'] ?? ''));
        $age = filter_var($_POST['age_months'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 240]]);
        $vaccinated = clean((string)($_POST['vaccination_status'] ?? 'Unknown'));
        $neutered = clean((string)($_POST['neutered_status'] ?? 'Unknown'));
        $description = required_text($_POST, 'description', 3000, 'Pet description');
        $health = required_text($_POST, 'health_info', 2000, 'Health condition');
        $reason = required_text($_POST, 'rehoming_reason', 2000, 'Reason for rehoming');
        if (!in_array($type, ['Dog','Cat','Rabbit','Bird','Other'], true) ||
            !in_array($gender, ['Male','Female'], true) || !in_array($size, ['Small','Medium','Large'], true) ||
            !in_array($vaccinated, ['Yes','No','Unknown'], true) ||
            !in_array($neutered, ['Yes','No','Unknown'], true) || $age === false) {
            $pdo->rollBack();
            respond(['error' => 'Check the pet type, age, gender, size, and care statuses.'], 422);
        }

        $previousSnapshot = submission_snapshot($existing);
        $updatedSnapshot = [
            'name' => $name, 'type' => $type, 'breed' => clean((string)($_POST['breed'] ?? '')),
            'age_months' => $age, 'gender' => $gender, 'size' => $size,
            'color' => clean((string)($_POST['color'] ?? '')), 'description' => $description,
            'health_info' => $health, 'vaccination_status' => $vaccinated,
            'neutered_status' => $neutered, 'rehoming_reason' => $reason,
        ];
        $movedFiles = [];
        try {
            $historyStmt = $pdo->prepare(
                "INSERT INTO pet_submission_history (pet_id,branch_id,from_status,to_status,changed_by,public_note,details)
                 VALUES (?,?,?,'Resubmitted for Review',?,?,?::jsonb) RETURNING id"
            );
            $historyStmt->execute([
                $id, $existing['branch_id'], $existing['review_status'], $user['id'], $responseMessage,
                json_encode(['previous' => $previousSnapshot, 'current' => $updatedSnapshot], JSON_UNESCAPED_UNICODE),
            ]);
            $historyId = (int)$historyStmt->fetchColumn();

            $photoStmt = $pdo->prepare('INSERT INTO pet_photos (pet_id,branch_id,photo,sort_order) VALUES (?,?,?,?)');
            $nextOrderStmt = $pdo->prepare('SELECT COALESCE(MAX(sort_order),-1)+1 FROM pet_photos WHERE pet_id=?');
            $attachmentStmt = $pdo->prepare(
                'INSERT INTO pet_submission_attachments
                    (pet_id,branch_id,history_id,uploaded_by,attachment_type,photo_path,original_name,mime_type,size_bytes)
                 VALUES (?,?,?, ?,\'photo\',?,?,?,?)'
            );
            $nextOrderStmt->execute([$id]);
            $sortOrder = (int)$nextOrderStmt->fetchColumn();
            foreach ($photoUploads as $upload) {
                $photoPath = store_owner_pet_photo($upload);
                $movedFiles[] = __DIR__ . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $photoPath);
                $photoStmt->execute([$id, $existing['branch_id'], $photoPath, $sortOrder++]);
                $attachmentStmt->execute([
                    $id, $existing['branch_id'], $historyId, $user['id'], $photoPath, $upload['original_name'],
                    $upload['mime_type'], $upload['size_bytes'],
                ]);
            }

            $documentStmt = $pdo->prepare(
                'INSERT INTO pet_submission_attachments
                    (pet_id,branch_id,history_id,uploaded_by,attachment_type,storage_name,original_name,mime_type,size_bytes)
                 VALUES (?,?,?, ?,\'supporting_document\',?,?,?,?)'
            );
            foreach ($documentUploads as $upload) {
                $storageName = store_submission_document($upload);
                $movedFiles[] = private_submission_directory() . DIRECTORY_SEPARATOR . $storageName;
                $documentStmt->execute([
                    $id, $existing['branch_id'], $historyId, $user['id'], $storageName, $upload['original_name'],
                    $upload['mime_type'], $upload['size_bytes'],
                ]);
            }

            $pdo->prepare(
                "UPDATE pets SET name=?,type=?,breed=?,age_months=?,gender=?,size=?,color=?,description=?,
                 health_info=?,vaccination_status=?,neutered_status=?,rehoming_reason=?,
                 status='Pending Adoption',review_status='Resubmitted for Review',updated_at=NOW()
                 WHERE id=?"
            )->execute([
                $name, $type, $updatedSnapshot['breed'], $age, $gender, $size, $updatedSnapshot['color'],
                $description, $health, $vaccinated, $neutered, $reason, $id,
            ]);
            $adminIds = $pdo->query("SELECT id FROM users WHERE role='admin' AND is_active=TRUE")->fetchAll(PDO::FETCH_COLUMN);
            foreach ($adminIds as $adminId) {
                create_pet_submission_notification(
                    $pdo, (int)$adminId, $id, 'rehoming_response_received',
                    'Pet owner submitted information', "$name has responded and is waiting for administrative review.",
                    "rehoming-response-admin-$historyId"
                );
            }
            create_pet_submission_notification(
                $pdo, (int)$user['id'], $id, 'rehoming_response_received',
                'Information submitted', "Your response for $name was received and is waiting for review.",
                "rehoming-response-owner-$historyId"
            );
            log_activity((int)$user['id'], 'PET_SUBMISSION_RESPONSE', "Pet #$id");
            $pdo->commit();
        } catch (PDOException $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            foreach ($movedFiles as $path) if (is_file($path)) unlink($path);
            if ($e->getCode() === '23505') {
                respond(['error' => 'A pet with this name and type is already awaiting or approved for rehoming.'], 409);
            }
            throw $e;
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            foreach ($movedFiles as $path) if (is_file($path)) unlink($path);
            throw $e;
        }
        respond(['message' => 'Your additional information was submitted for review.']);

    case 'owner-pet-review':
        require_method('POST', 'PUT');
        $admin = require_role('admin', 'branch_admin');
        $id = valid_id($_GET['id'] ?? $data['id'] ?? null);
        $status = clean((string)($data['review_status'] ?? ''));
        if ($status === 'Information Requested') $status = 'Needs More Information';
        $note = application_text($data, 'review_note', 2000, 'Review note', false);
        if (!in_array($status, ['Approved','Rejected','Needs More Information'], true)) {
            respond(['error' => 'Choose an approval, rejection, or information request decision.'], 422);
        }
        if (in_array($status, ['Rejected','Needs More Information'], true) && $note === '') {
            respond(['error' => $status === 'Rejected' ? 'Explain why this submission was rejected.' : 'Explain what additional information is needed.'], 422);
        }
        $pdo = db();
        $pdo->beginTransaction();
        $stmt = $pdo->prepare('SELECT * FROM pets WHERE id=? AND submission_owner_id IS NOT NULL AND deleted_at IS NULL FOR UPDATE');
        $stmt->execute([$id]);
        $pet = $stmt->fetch();
        if (!$pet) {
            $pdo->rollBack();
            respond(['error' => 'Pet submission not found.'], 404);
        }
        if ($admin['role'] === 'branch_admin') assert_branch_access($admin, (int)$pet['branch_id']);
        if ($pet['status'] === 'Adopted') {
            $pdo->rollBack();
            respond(['error' => 'An adopted pet submission can no longer be reviewed.'], 409);
        }
        if (!in_array($pet['review_status'], ['Pending','Resubmitted for Review'], true)) {
            $pdo->rollBack();
            respond(['error' => 'This submission is not waiting for administrative review.'], 409);
        }
        try {
            $pdo->prepare(
                'UPDATE pets SET review_status=?,review_note=?,reviewed_by=?,reviewed_at=NOW(),
                 status=CASE WHEN ? = \'Approved\' THEN \'Available\' ELSE \'Pending Adoption\' END,updated_at=NOW()
                 WHERE id=?'
            )->execute([$status, $note, $admin['id'], $status, $id]);
            $historyStmt = $pdo->prepare(
                'INSERT INTO pet_submission_history (pet_id,branch_id,from_status,to_status,changed_by,public_note,details)
                 VALUES (?,?,?,?,?,?,?::jsonb) RETURNING id'
            );
            $historyStmt->execute([
                $id, $pet['branch_id'], $pet['review_status'], $status, $admin['id'], $note ?: null,
                json_encode(['current' => submission_snapshot($pet)], JSON_UNESCAPED_UNICODE),
            ]);
            $historyId = (int)$historyStmt->fetchColumn();
            $ownerId = (int)$pet['submission_owner_id'];
            $title = $status === 'Approved' ? 'Pet submission approved'
                : ($status === 'Rejected' ? 'Pet submission rejected' : 'More information requested');
            $message = $status === 'Approved'
                ? "Your submission for {$pet['name']} was approved and is now available for adoption."
                : ($status === 'Rejected'
                    ? "Your submission for {$pet['name']} was rejected: $note"
                    : "More information is needed for {$pet['name']}: $note");
            create_pet_submission_notification(
                $pdo, $ownerId, $id, 'rehoming_review_update', $title, $message,
                "rehoming-review-owner-$historyId"
            );
            log_activity((int)$admin['id'], 'PET_SUBMISSION_' . strtoupper(str_replace(' ', '_', $status)), "Pet #$id");
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        respond(['message' => 'Pet submission review saved.']);

    case 'deleted-pets':
        require_method('GET');
        $viewer = require_role('admin');
        $stmt = db()->query(
            'SELECT p.id,p.name,p.type,p.breed,p.age_months,p.gender,p.size,p.photo,p.status,
                    p.review_status,p.deleted_at,p.deletion_reason,p.deletion_reason_details,
                    p.submission_owner_id,u.full_name AS owner_name,
                    d.full_name AS deleted_by_name
             FROM pets p
             LEFT JOIN users u ON u.id=p.submission_owner_id
             LEFT JOIN users d ON d.id=p.deleted_by
             WHERE p.deleted_at IS NOT NULL
             ORDER BY p.deleted_at DESC,p.id DESC'
        );
        $audit = db()->query(
            'SELECT id,pet_id,action,actor_name,reason,explanation,pet_name,pet_type,
                    pet_status,review_status,created_at
             FROM pet_deletion_audit
             ORDER BY created_at DESC,id DESC
             LIMIT 100'
        );
        respond(['pets' => $stmt->fetchAll(), 'audit' => $audit->fetchAll()]);

    case 'restore-pet':
        require_method('POST');
        $admin = require_role('admin');
        $id = valid_id($data['id'] ?? $_GET['id'] ?? null);
        $pdo = db();
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare('SELECT * FROM pets WHERE id=? AND deleted_at IS NOT NULL FOR UPDATE');
            $stmt->execute([$id]);
            $pet = $stmt->fetch();
            if (!$pet) {
                $pdo->rollBack();
                respond(['error' => 'Archived pet record not found.'], 404);
            }
            $pdo->prepare(
                'UPDATE pets SET deleted_at=NULL,deleted_by=NULL,deletion_reason=NULL,
                 deletion_reason_details=NULL,updated_at=NOW() WHERE id=?'
            )->execute([$id]);
            $audit = $pdo->prepare(
                "INSERT INTO pet_deletion_audit
                    (pet_id,branch_id,action,actor_id,actor_name,pet_name,pet_type,pet_status,review_status)
                 VALUES (?,?,'restored',?,?,?,?,?,?) RETURNING id"
            );
            $audit->execute([
                $id, $pet['branch_id'], $admin['id'], $admin['full_name'], $pet['name'], $pet['type'],
                $pet['status'], $pet['review_status'],
            ]);
            $auditId = (int)$audit->fetchColumn();
            if ($pet['submission_owner_id'] !== null) {
                create_pet_submission_notification(
                    $pdo, (int)$pet['submission_owner_id'], $id, 'pet_record_restored',
                    'Pet record restored', "An administrator restored {$pet['name']}'s record.",
                    "pet-restored-owner-$auditId"
                );
            }
            log_activity((int)$admin['id'], 'PET_RESTORED', "Pet #$id · {$pet['name']}");
            $pdo->commit();
        } catch (PDOException $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            if ($e->getCode() === '23505') {
                respond(['error' => 'This record cannot be restored because an active pet submission now uses the same name and type.'], 409);
            }
            throw $e;
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        respond(['message' => 'Pet record restored.']);

    case 'pet':
        $id = valid_id($_GET['id'] ?? $data['id'] ?? null);
        if ($method === 'GET') {
            $stmt = db()->prepare(
                'SELECT p.*,b.name AS branch_name,b.address AS branch_address,b.phone AS branch_phone,
                        b.latitude AS branch_latitude,b.longitude AS branch_longitude,
                        b.map_address AS branch_map_address,b.is_active AS branch_is_active
                 FROM pets p JOIN branches b ON b.id=p.branch_id
                 WHERE p.id=? AND p.deleted_at IS NULL'
            );
            $stmt->execute([$id]);
            $pet = $stmt->fetch();
            if (!$pet) respond(['error' => 'Pet not found.'], 404);
            $viewer = current_user();
            $isOwner = $viewer && (int)$pet['submission_owner_id'] === (int)$viewer['id'];
            $isStaff = $viewer && is_staff_user($viewer);
            if ($isStaff) assert_branch_access($viewer, (int)$pet['branch_id']);
            if (!$isStaff && !bool_value($pet['branch_is_active'])) {
                respond(['error' => 'Pet not found.'], 404);
            }
            if ($pet['review_status'] !== 'Approved' && !$isOwner && !$isStaff) {
                respond(['error' => 'Pet not found.'], 404);
            }
            unset($pet['deleted_at'], $pet['deleted_by'], $pet['deletion_reason'], $pet['deletion_reason_details'], $pet['branch_is_active']);
            $records = db()->prepare('SELECT id,record_type,title,notes,record_date,next_due_date,veterinarian FROM pet_health_records WHERE pet_id=? ORDER BY record_date DESC');
            $records->execute([$id]);
            $photos = db()->prepare('SELECT photo FROM pet_photos WHERE pet_id=? ORDER BY sort_order,id');
            $photos->execute([$id]);
            $pet['photos'] = array_column($photos->fetchAll(), 'photo');
            $pet['is_own_pet'] = (bool)$isOwner;
            if (!$isOwner && !$isStaff) {
                unset($pet['submission_owner_id'], $pet['created_by'], $pet['review_note'], $pet['reviewed_by'], $pet['reviewed_at'], $pet['rehoming_reason']);
            }
            respond(['pet' => $pet, 'health_records' => $records->fetchAll()]);
        }
        $staff = require_role('staff', 'admin');
        if ($method === 'PUT' || $method === 'POST') {
            $payload = $method === 'POST' ? $_POST : $data;
            $stmt = db()->prepare('SELECT photo,branch_id,status FROM pets WHERE id=? AND deleted_at IS NULL');
            $stmt->execute([$id]);
            $existing = $stmt->fetch();
            if (!$existing) respond(['error' => 'Pet not found.'], 404);
            assert_branch_access($staff, (int)$existing['branch_id']);
            $name = required_text($payload, 'name', 80, 'Pet name');
            if (mb_strlen($name) < 2 || !preg_match('/\p{L}/u', $name)) {
                respond(['error' => 'Enter a pet name containing at least two characters and a letter.'], 422);
            }
            $type = clean((string)($payload['type'] ?? ''));
            $gender = clean((string)($payload['gender'] ?? ''));
            $size = clean((string)($payload['size'] ?? ''));
            $age = filter_var($payload['age_months'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 240]]);
            $status = clean((string)($payload['status'] ?? 'Available'));
            if (!in_array($type, ['Dog','Cat','Rabbit','Bird','Other'], true) ||
                !in_array($gender, ['Male','Female','Unknown'], true) || !in_array($size, ['Small','Medium','Large'], true) ||
                !in_array($status, ['Available','Pending Adoption','Adopted','Unavailable'], true) || $age === false) {
                respond(['error' => 'Check the pet type, age, gender, size, and status.'], 422);
            }
            $breed = required_text($payload, 'breed', 80, 'Breed');
            $description = required_text($payload, 'description', 3000, 'Pet description');
            $health = required_text($payload, 'health_info', 2000, 'Health information');
            if (mb_strlen($description) < 10) respond(['error' => 'Pet description must be at least 10 characters.'], 422);
            $photo = $method === 'POST' ? image_upload($existing['photo']) : $existing['photo'];
            $branchId = $staff['role'] === 'admin'
                ? (branch_id_from($payload, $staff, false) ?? (int)$existing['branch_id'])
                : (int)$existing['branch_id'];
            $branchChanged = $branchId !== (int)$existing['branch_id'];
            if ($branchChanged && $existing['status'] === 'Adopted') {
                respond(['error' => 'An adopted pet record cannot be transferred to another branch.'], 409);
            }
            $pdo = db();
            $pdo->beginTransaction();
            try {
                if ($branchChanged) {
                    $openApplication = $pdo->prepare(
                        "SELECT 1 FROM adoption_applications
                         WHERE pet_id=? AND status IN ('Pending','Under Review','For Interview') LIMIT 1 FOR UPDATE"
                    );
                    $openApplication->execute([$id]);
                    if ($openApplication->fetchColumn()) {
                        $pdo->rollBack();
                        respond(['error' => 'Resolve open adoption applications before transferring this pet.'], 409);
                    }
                }
                $stmt = $pdo->prepare(
                    'UPDATE pets SET name=?,type=?,breed=?,age_months=?,gender=?,size=?,color=?,description=?,health_info=?,photo=?,status=?,branch_id=?,updated_at=NOW() WHERE id=? AND deleted_at IS NULL'
                );
                $stmt->execute([
                    $name, $type, $breed, $age, $gender, $size,
                    clean((string)($payload['color'] ?? '')), $description,
                    $health, $photo, $status, $branchId, $id,
                ]);
                if ($branchChanged) {
                    foreach (['pet_photos','pet_submission_attachments','pet_submission_history','pet_deletion_audit','pet_health_records'] as $table) {
                        $pdo->prepare("UPDATE $table SET branch_id=? WHERE pet_id=?")->execute([$branchId, $id]);
                    }
                }
                log_activity((int)$staff['id'], 'PET_UPDATED', $name);
                $pdo->commit();
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                throw $e;
            }
            if ($photo !== $existing['photo'] && str_starts_with((string)$existing['photo'], 'uploads/pets/')) {
                $oldPhoto = __DIR__ . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $existing['photo']);
                if (is_file($oldPhoto)) unlink($oldPhoto);
            }
            respond(['message' => 'Pet profile updated.']);
        }
        if ($method === 'DELETE') {
            $admin = require_role('admin');
            $reason = clean((string)($data['reason'] ?? ''));
            $explanation = trim((string)($data['explanation'] ?? ''));
            $allowedReasons = ['duplicate','inappropriate','policy_violation','owner_request','other'];
            if (!in_array($reason, $allowedReasons, true) ||
                ($reason === 'other' && ($explanation === '' || mb_strlen($explanation) > 1000)) ||
                mb_strlen($explanation) > 1000) {
                respond(['error' => 'Choose a deletion reason and provide a brief explanation when selecting Other.'], 422);
            }
            $pdo = db();
            $pdo->beginTransaction();
            try {
                $stmt = $pdo->prepare('SELECT * FROM pets WHERE id=? AND deleted_at IS NULL FOR UPDATE');
                $stmt->execute([$id]);
                $pet = $stmt->fetch();
                if (!$pet) {
                    $pdo->rollBack();
                    respond(['error' => 'Pet record not found.'], 404);
                }
                $pdo->prepare(
                    'UPDATE pets SET deleted_at=NOW(),deleted_by=?,deletion_reason=?,
                     deletion_reason_details=?,updated_at=NOW() WHERE id=? AND deleted_at IS NULL'
                )->execute([$admin['id'], $reason, $explanation ?: null, $id]);
                $audit = $pdo->prepare(
                    "INSERT INTO pet_deletion_audit
                        (pet_id,branch_id,action,actor_id,actor_name,reason,explanation,pet_name,pet_type,pet_status,review_status)
                     VALUES (?,?,'deleted',?,?,?,?,?,?,?,?) RETURNING id"
                );
                $audit->execute([
                    $id, $pet['branch_id'], $admin['id'], $admin['full_name'], $reason, $explanation ?: null,
                    $pet['name'], $pet['type'], $pet['status'], $pet['review_status'],
                ]);
                $auditId = (int)$audit->fetchColumn();
                if ($pet['submission_owner_id'] !== null) {
                    create_pet_submission_notification(
                        $pdo, (int)$pet['submission_owner_id'], $id, 'pet_record_archived',
                        'Pet record archived', "An administrator archived {$pet['name']}'s submission.",
                        "pet-archived-owner-$auditId"
                    );
                }
                log_activity((int)$admin['id'], 'PET_ARCHIVED', "Pet #$id · {$pet['name']}");
                $pdo->commit();
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                throw $e;
            }
            respond(['message' => 'Pet record moved to Deleted records.']);
        }
        respond(['error' => 'Method not allowed.'], 405);

    case 'applications':
        if ($method === 'GET') {
            $user = require_login();
            $conditions = [];
            $params = [];
            if (!is_staff_user($user)) {
                $conditions[] = '(a.adopter_id = ? OR p.submission_owner_id = ?)';
                $params[] = $user['id'];
                $params[] = $user['id'];
            } elseif ($user['role'] !== 'admin') {
                [$branchClause, $branchParams] = branch_scope_sql($user, 'a.branch_id');
                $conditions[] = $branchClause;
                array_push($params, ...$branchParams);
            }
            $search = $_GET['search'] ?? '';
            if (!is_string($search) || mb_strlen($search) > 100) {
                respond(['error' => 'Application search must be 100 characters or fewer.'], 422);
            }
            $search = trim($search);
            if ($search !== '') {
                $searchTerm = '%' . $search . '%';
                $conditions[] = "(COALESCE(a.applicant_full_name,u.full_name) ILIKE ?
                                  OR COALESCE(a.applicant_email,u.email) ILIKE ?
                                  OR a.id::text ILIKE ?
                                  OR ('APP-' || LPAD(a.id::text,6,'0')) ILIKE ?)";
                array_push($params, $searchTerm, $searchTerm, $searchTerm, $searchTerm);
            }
            $status = $_GET['status'] ?? '';
            $statuses = ['Pending','Under Review','For Interview','Approved','Rejected','Completed'];
            if (!is_string($status) || ($status !== '' && !in_array($status, $statuses, true))) {
                respond(['error' => 'Choose a valid application status.'], 422);
            }
            if ($status !== '') {
                $conditions[] = 'a.status = ?';
                $params[] = $status;
            }
            $where = $conditions ? 'WHERE ' . implode(' AND ', $conditions) : '';
            $sql = "SELECT a.*,p.name AS pet_name,p.photo AS pet_photo,p.status AS pet_status,
                           p.submission_owner_id,
                           COALESCE(a.applicant_full_name,u.full_name) AS adopter_name,
                           COALESCE(a.applicant_email,u.email) AS adopter_email,
                           COALESCE(a.applicant_phone,u.phone) AS adopter_phone,
                           'APP-' || LPAD(a.id::text,6,'0') AS application_code
                    FROM adoption_applications a JOIN pets p ON p.id=a.pet_id
                    JOIN users u ON u.id=a.adopter_id $where ORDER BY a.created_at DESC,a.id DESC";
            $stmt = db()->prepare($sql);
            $stmt->execute($params);
            $applications = $stmt->fetchAll();
            foreach ($applications as &$application) {
                $application['is_owner_inquiry'] = !is_staff_user($user) &&
                    (int)$application['submission_owner_id'] === (int)$user['id'] &&
                    (int)$application['adopter_id'] !== (int)$user['id'];
                unset($application['submission_owner_id']);
            }
            unset($application);
            respond(['applications' => $applications]);
        }
        require_method('POST');
        $user = require_role('adopter');
        $petId = valid_id($data['pet_id'] ?? null);
        $fullName = application_text($data, 'applicant_full_name', 120, 'Full name');
        $age = filter_var($data['applicant_age'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 18, 'max_range' => 120]]);
        if ($age === false) respond(['error' => 'Applicants must be at least 18 years old.'], 422);
        $gender = application_text($data, 'applicant_gender', 30, 'Gender');
        if (!in_array($gender, ['Female','Male','Non-binary','Other','Prefer not to say'], true)) {
            respond(['error' => 'Choose a valid gender option.'], 422);
        }
        $phone = application_text($data, 'applicant_phone', 30, 'Contact number');
        $phoneDigits = preg_match_all('/\d/', $phone);
        if (!preg_match('/^\+?[\d\s().-]{7,30}$/', $phone) || $phoneDigits < 7 || $phoneDigits > 15) {
            respond(['error' => 'Enter a valid contact number with 7 to 15 digits.'], 422);
        }
        $email = application_text($data, 'applicant_email', 150, 'Email address');
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            respond(['error' => 'Enter a valid email address.'], 422);
        }
        $address = application_text($data, 'applicant_address', 1000, 'Complete address');
        $occupation = application_text($data, 'occupation', 120, 'Occupation');
        $reasonForPet = application_text($data, 'reason_for_pet', 2000, 'Reason for choosing this pet');
        $reason = application_text($data, 'reason', 3000, 'Adoption commitment');
        if (mb_strlen($reason) < 20 || mb_strlen($reasonForPet) < 20) {
            respond(['error' => 'Please provide at least 20 characters for both adoption questions.'], 422);
        }
        $housing = application_text($data, 'housing_type', 30, 'Type of residence');
        if (!in_array($housing, ['House','Apartment','Condominium','Other'], true)) {
            respond(['error' => 'Choose a valid residence type.'], 422);
        }
        $ownership = application_text($data, 'home_ownership', 20, 'Home ownership');
        if (!in_array($ownership, ['Owned','Rented'], true)) {
            respond(['error' => 'Choose whether your home is owned or rented.'], 422);
        }
        $householdMembers = filter_var($data['household_members'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 30]]);
        if ($householdMembers === false) respond(['error' => 'Household members must be between 1 and 30.'], 422);
        $hoursAlone = filter_var($data['hours_alone'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 24]]);
        if ($hoursAlone === false) respond(['error' => 'Hours alone must be between 0 and 24.'], 422);
        $fencedYard = application_boolean($data, 'fenced_yard', 'fenced yard');
        $householdAgrees = application_boolean($data, 'household_agrees', 'household agreement');
        $hasOtherPets = application_boolean($data, 'has_other_pets', 'other pets');
        $ownedPetBefore = application_boolean($data, 'owned_pet_before', 'previous pet ownership');
        $currentlyHasPets = application_boolean($data, 'currently_has_pets', 'current pets');
        $canProvideCare = application_boolean($data, 'can_provide_care', 'ability to provide care');
        $willingMedicalCare = application_boolean($data, 'willing_medical_care', 'medical care commitment');
        $lifetimeCommitment = application_boolean($data, 'lifetime_commitment', 'lifetime commitment');
        $postAdoptionMonitoring = application_boolean($data, 'post_adoption_monitoring', 'post-adoption monitoring');
        $termsAccepted = application_boolean($data, 'terms_accepted', 'adoption terms');
        if (!$termsAccepted) respond(['error' => 'Agree to the adoption terms before submitting.'], 422);
        $otherPetsDetails = application_text($data, 'other_pets_details', 1000, 'Other pet details', false);
        if ($hasOtherPets && $otherPetsDetails === '') {
            respond(['error' => 'Describe the type and number of pets in your home.'], 422);
        }
        $caregiver = application_text($data, 'caregiver_name', 200, 'Caregiver');
        $uploads = validate_application_uploads();
        $documentDirectory = private_document_directory();
        $movedFiles = [];
        try {
            $pdo = db();
            $pdo->beginTransaction();
            $petStmt = $pdo->prepare("SELECT id,name,type,breed,age_months,status,submission_owner_id,branch_id FROM pets WHERE id=? AND review_status='Approved' AND deleted_at IS NULL FOR UPDATE");
            $petStmt->execute([$petId]);
            $pet = $petStmt->fetch();
            if (!$pet || $pet['status'] !== 'Available') {
                $pdo->rollBack();
                respond(['error' => 'This pet is no longer available for applications.'], 409);
            }
            $branchId = (int)$pet['branch_id'];
            $branchActive = $pdo->prepare('SELECT is_active FROM branches WHERE id=?');
            $branchActive->execute([$branchId]);
            if (!bool_value($branchActive->fetchColumn())) {
                $pdo->rollBack();
                respond(['error' => 'This pet is no longer available for applications.'], 409);
            }
            $preferredBranchId = $data['preferred_branch_id'] ?? $branchId;
            $preferredBranchId = branch_id_from(['branch_id' => $preferredBranchId], ['role' => 'admin']);
            if ((int)($pet['submission_owner_id'] ?? 0) === (int)$user['id']) {
                $pdo->rollBack();
                respond(['error' => 'You cannot apply to adopt a pet you submitted.'], 403);
            }
            $stmt = $pdo->prepare(
                'INSERT INTO adoption_applications (
                    pet_id,branch_id,preferred_branch_id,adopter_id,applicant_full_name,applicant_age,applicant_gender,applicant_phone,
                    applicant_email,applicant_address,occupation,pet_name_snapshot,pet_type_snapshot,
                    pet_breed_snapshot,pet_age_months_snapshot,reason,reason_for_pet,housing_type,
                    home_ownership,fenced_yard,household_members,household_agrees,has_other_pets,
                    other_pets_details,owned_pet_before,currently_has_pets,caregiver_name,hours_alone,
                    can_provide_care,willing_medical_care,lifetime_commitment,post_adoption_monitoring,
                    terms_accepted,terms_accepted_at,pet_experience
                 ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id'
            );
            $stmt->execute([
                $petId, $branchId, $preferredBranchId, $user['id'], $fullName, $age, $gender, $phone, $email, $address, $occupation,
                $pet['name'], $pet['type'], $pet['breed'], $pet['age_months'], $reason, $reasonForPet,
                $housing, $ownership, $fencedYard ? 'true' : 'false', $householdMembers,
                $householdAgrees ? 'true' : 'false', $hasOtherPets ? 'true' : 'false', $otherPetsDetails,
                $ownedPetBefore ? 'true' : 'false', $currentlyHasPets ? 'true' : 'false', $caregiver,
                $hoursAlone, $canProvideCare ? 'true' : 'false', $willingMedicalCare ? 'true' : 'false',
                $lifetimeCommitment ? 'true' : 'false', $postAdoptionMonitoring ? 'true' : 'false',
                'true', date('Y-m-d H:i:s'), null,
            ]);
            $applicationId = (int)$stmt->fetchColumn();
            foreach ($uploads as $upload) {
                $storageName = 'app_' . bin2hex(random_bytes(24)) . '.' . $upload['extension'];
                $target = $documentDirectory . DIRECTORY_SEPARATOR . $storageName;
                if (!move_uploaded_file($upload['tmp_name'], $target)) {
                    $pdo->rollBack();
                    foreach ($movedFiles as $movedFile) if (is_file($movedFile)) unlink($movedFile);
                    respond(['error' => 'A document could not be stored securely. Please try again.'], 500);
                }
                $movedFiles[] = $target;
                $doc = $pdo->prepare(
                    'INSERT INTO adoption_documents (application_id,branch_id,document_type,original_name,storage_name,mime_type,size_bytes)
                     VALUES (?,?,?,?,?,?,?)'
                );
                $doc->execute([
                    $applicationId, $branchId, $upload['document_type'], $upload['original_name'],
                    $storageName, $upload['mime_type'], $upload['size_bytes'],
                ]);
            }
            $pdo->prepare("UPDATE pets SET status='Pending Adoption',updated_at=NOW() WHERE id=?")->execute([$petId]);
            $pdo->prepare(
                "INSERT INTO adoption_status_history (application_id,branch_id,to_status,changed_by) VALUES (?,?,'Pending',?)"
            )->execute([$applicationId, $branchId, $user['id']]);
            log_activity((int)$user['id'], 'APPLICATION_SUBMITTED', "Pet #$petId");
            $recipients = [];
            if (!empty($pet['submission_owner_id'])) {
                $recipients[(int)$pet['submission_owner_id']] = [
                    'New adoption inquiry',
                    'A new adoption inquiry was received for ' . $pet['name'] . '.',
                ];
            }
            $adminIds = $pdo->query("SELECT id FROM users WHERE role='admin' AND is_active=TRUE")->fetchAll(PDO::FETCH_COLUMN);
            foreach ($adminIds as $adminId) {
                $recipients[(int)$adminId] = [
                    'New adoption application',
                    'A new adoption application was submitted for ' . $pet['name'] . '.',
                ];
            }
            $notification = $pdo->prepare(
                "INSERT INTO notifications (user_id,application_id,pet_id,branch_id,event_type,title,message,dedupe_key)
                 VALUES (?, ?, ?, ?, 'adoption_application', ?, ?, ?)
                 ON CONFLICT (user_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING"
            );
            foreach ($recipients as $recipientId => [$title, $message]) {
                $notification->execute([
                    $recipientId, $applicationId, $petId, $branchId, $title, $message,
                    "adoption-application-$applicationId",
                ]);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if (db()->inTransaction()) db()->rollBack();
            foreach ($movedFiles as $movedFile) if (is_file($movedFile)) unlink($movedFile);
            if ($e instanceof PDOException && $e->getCode() === '23505') {
                respond(['error' => 'You already have an active application for this pet.'], 409);
            }
            throw $e;
        }
        respond([
            'message' => 'Your application has been submitted.',
            'application_id' => $applicationId,
            'application_code' => sprintf('APP-%06d', $applicationId),
            'status' => 'Pending',
        ], 201);

    case 'notifications':
        $user = require_login();
        if ($method === 'GET') {
            $stmt = db()->prepare(
                "SELECT n.id,n.application_id,n.pet_id,n.event_type,n.title,n.message,n.read_at,n.created_at,
                        p.name AS pet_name,p.review_status AS pet_review_status,
                        CASE WHEN n.application_id IS NULL THEN NULL
                             ELSE 'APP-' || LPAD(n.application_id::text,6,'0') END AS application_code
                 FROM notifications n LEFT JOIN pets p ON p.id=n.pet_id
                 WHERE n.user_id=? ORDER BY n.created_at DESC,n.id DESC LIMIT 100"
            );
            $stmt->execute([$user['id']]);
            respond(['notifications' => $stmt->fetchAll()]);
        }
        require_method('POST', 'PUT');
        if (($_GET['all'] ?? '') === '1' || ($data['all'] ?? false) === true) {
            $stmt = db()->prepare('UPDATE notifications SET read_at=COALESCE(read_at,NOW()) WHERE user_id=? AND read_at IS NULL');
            $stmt->execute([$user['id']]);
            respond(['message' => 'All notifications marked as read.', 'updated' => $stmt->rowCount()]);
        }
        $id = valid_id($_GET['id'] ?? $data['id'] ?? null);
        $stmt = db()->prepare('UPDATE notifications SET read_at=COALESCE(read_at,NOW()) WHERE id=? AND user_id=? RETURNING id');
        $stmt->execute([$id, $user['id']]);
        if (!$stmt->fetchColumn()) respond(['error' => 'Notification not found.'], 404);
        respond(['message' => 'Notification marked as read.']);

    case 'pet-submission-file':
        require_method('GET');
        $user = require_login();
        $id = valid_id($_GET['id'] ?? null);
        $stmt = db()->prepare(
            'SELECT a.*,p.submission_owner_id
             FROM pet_submission_attachments a JOIN pets p ON p.id=a.pet_id
             WHERE a.id=? AND a.attachment_type=\'supporting_document\''
        );
        $stmt->execute([$id]);
        $attachment = $stmt->fetch();
        if (!$attachment) respond(['error' => 'Supporting document not found.'], 404);
        if (is_staff_user($user)) {
            assert_branch_access($user, (int)$attachment['branch_id']);
        } elseif ((int)$attachment['submission_owner_id'] !== (int)$user['id']) {
            respond(['error' => 'Supporting document not found.'], 404);
        }
        if (!preg_match('/^rehoming_[a-f0-9]{48}\.(jpg|png|pdf|webp)$/', (string)$attachment['storage_name'])) {
            respond(['error' => 'Supporting document not found.'], 404);
        }
        $directory = private_submission_directory();
        $path = realpath($directory . DIRECTORY_SEPARATOR . $attachment['storage_name']);
        if ($path === false || !is_file($path) || !str_starts_with($path, $directory . DIRECTORY_SEPARATOR)) {
            respond(['error' => 'Supporting document not found.'], 404);
        }
        $downloadName = preg_replace('/[^A-Za-z0-9._ -]/', '_', $attachment['original_name']) ?: 'document';
        header('Content-Type: ' . $attachment['mime_type']);
        header('Content-Disposition: inline; filename="' . str_replace('"', '', $downloadName) . '"; filename*=UTF-8\'\'' . rawurlencode($attachment['original_name']));
        header('Content-Length: ' . filesize($path));
        header('Cache-Control: private, no-store, max-age=0');
        header('X-Content-Type-Options: nosniff');
        header("Content-Security-Policy: sandbox; default-src 'none'");
        readfile($path);
        exit;

    case 'rehoming-photo':
        require_method('GET');
        require_role('admin');
        $petId = valid_id($_GET['pet_id'] ?? null);
        $photoPath = $_GET['photo'] ?? '';
        if (!is_string($photoPath) || !preg_match('/^uploads\/pets\/[A-Za-z0-9._-]+$/', $photoPath)) {
            respond(['error' => 'Pet photo not found.'], 404);
        }
        $photoStmt = db()->prepare(
            'SELECT 1 FROM pets p
             WHERE p.id=? AND (p.photo=? OR EXISTS (
                 SELECT 1 FROM pet_photos pp WHERE pp.pet_id=p.id AND pp.photo=?
             ))'
        );
        $photoStmt->execute([$petId, $photoPath, $photoPath]);
        if (!$photoStmt->fetchColumn()) respond(['error' => 'Pet photo not found.'], 404);
        $uploadDirectory = realpath(__DIR__ . DIRECTORY_SEPARATOR . 'uploads' . DIRECTORY_SEPARATOR . 'pets');
        $path = realpath(__DIR__ . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $photoPath));
        if ($uploadDirectory === false || $path === false || !is_file($path) ||
            !str_starts_with($path, $uploadDirectory . DIRECTORY_SEPARATOR)) {
            respond(['error' => 'Pet photo not found.'], 404);
        }
        $fileInfo = new finfo(FILEINFO_MIME_TYPE);
        $mimeType = $fileInfo->file($path);
        if (!in_array($mimeType, ['image/jpeg','image/png','image/webp'], true)) {
            respond(['error' => 'Pet photo not found.'], 404);
        }
        header('Content-Type: ' . $mimeType);
        header('Content-Length: ' . filesize($path));
        header('Content-Disposition: inline; filename="' . basename($path) . '"');
        header('Cache-Control: private, no-store, max-age=0');
        header('X-Content-Type-Options: nosniff');
        header("Content-Security-Policy: sandbox; default-src 'none'");
        readfile($path);
        exit;

    case 'application':
        if ($method === 'GET') {
            $pdfRequested = ($_GET['pdf'] ?? '') === '1';
            $user = $pdfRequested ? require_role('admin', 'branch_admin') : require_login();
            $id = valid_id($_GET['id'] ?? null);
            $stmt = db()->prepare(
                "SELECT a.*,p.name AS pet_name,p.photo AS pet_photo,p.submission_owner_id,
                        p.id AS pet_listing_id,
                        COALESCE(a.pet_type_snapshot,p.type) AS pet_type,
                        COALESCE(a.pet_breed_snapshot,p.breed) AS pet_breed,
                        COALESCE(a.pet_age_months_snapshot,p.age_months) AS pet_age_months,
                        p.status AS pet_status,p.gender AS pet_gender,
                        owner.full_name AS pet_owner_name,owner.email AS pet_owner_email,
                        owner.phone AS pet_owner_phone,owner.address AS pet_owner_address,
                        COALESCE(a.applicant_full_name,u.full_name) AS adopter_name,
                        COALESCE(a.applicant_email,u.email) AS adopter_email,
                        COALESCE(a.applicant_phone,u.phone) AS adopter_phone,
                        COALESCE(a.applicant_address,u.address) AS adopter_address,
                        'APP-' || LPAD(a.id::text,6,'0') AS application_code
                 FROM adoption_applications a JOIN pets p ON p.id=a.pet_id
                 JOIN users u ON u.id=a.adopter_id
                 LEFT JOIN users owner ON owner.id=p.submission_owner_id
                 WHERE a.id=?"
            );
            $stmt->execute([$id]);
            $application = $stmt->fetch();
            if (!$application) respond(['error' => 'Application not found.'], 404);
            if (is_staff_user($user)) assert_branch_access($user, (int)$application['branch_id']);
            $isApplicant = !is_staff_user($user) &&
                (int)$application['adopter_id'] === (int)$user['id'];
            $isPetOwner = !is_staff_user($user) &&
                (int)$application['submission_owner_id'] === (int)$user['id'];
            if (!is_staff_user($user) && !$isApplicant && !$isPetOwner) {
                respond(['error' => 'Application not found.'], 404);
            }
            $application['pet_owner_inquiry'] = $isPetOwner && !$isApplicant;
            if (!$pdfRequested) {
                unset(
                    $application['submission_owner_id'],
                    $application['pet_listing_id'],
                    $application['pet_owner_name'],
                    $application['pet_owner_email'],
                    $application['pet_owner_phone'],
                    $application['pet_owner_address']
                );
            }
            if ($application['pet_owner_inquiry']) {
                unset($application['applicant_address'], $application['adopter_address']);
            }
            if (!is_staff_user($user)) {
                $history = db()->prepare(
                    'SELECT h.id,h.from_status,h.to_status,h.public_note,h.created_at,u.full_name AS changed_by
                     FROM adoption_status_history h LEFT JOIN users u ON u.id=h.changed_by
                     WHERE h.application_id=? ORDER BY h.created_at,h.id'
                );
                $interviews = db()->prepare(
                    "SELECT id,scheduled_at,'' AS assessment,interview_status,created_at
                     FROM adoption_interviews WHERE application_id=? ORDER BY scheduled_at"
                );
            } else {
                $history = db()->prepare(
                    'SELECT h.id,h.from_status,h.to_status,h.public_note,h.internal_note,h.created_at,u.full_name AS changed_by
                     FROM adoption_status_history h LEFT JOIN users u ON u.id=h.changed_by
                     WHERE h.application_id=? ORDER BY h.created_at,h.id'
                );
                $interviews = db()->prepare(
                    'SELECT id,scheduled_at,assessment,interview_status,created_at
                     FROM adoption_interviews WHERE application_id=? ORDER BY scheduled_at'
                );
            }
            $history->execute([$id]);
            $interviews->execute([$id]);
            $documents = db()->prepare(
                'SELECT id,document_type,original_name,mime_type,size_bytes,created_at
                 FROM adoption_documents WHERE application_id=? ORDER BY created_at,id'
            );
            if ($application['pet_owner_inquiry']) {
                $documentRows = [];
            } else {
                $documents->execute([$id]);
                $documentRows = $documents->fetchAll();
            }
            respond([
                'application' => $application,
                'history' => $history->fetchAll(),
                'interviews' => $interviews->fetchAll(),
                'documents' => $documentRows,
            ]);
        }
        require_method('PUT', 'POST');
        $staff = require_role('staff', 'admin');
        $id = valid_id($_GET['id'] ?? $data['id'] ?? null);
        $status = application_text($data, 'status', 20, 'Application status');
        if (!in_array($status, ['Pending','Under Review','For Interview','Approved','Rejected','Completed'], true)) {
            respond(['error' => 'Choose a valid application status.'], 422);
        }
        $remarks = application_text($data, 'staff_remarks', 3000, 'Applicant update', false);
        try {
            db()->beginTransaction();
            $stmt = db()->prepare('SELECT * FROM adoption_applications WHERE id=? FOR UPDATE');
            $stmt->execute([$id]);
            $application = $stmt->fetch();
            if (!$application) {
                db()->rollBack();
                respond(['error' => 'Application not found.'], 404);
            }
            assert_branch_access($staff, isset($application['branch_id']) ? (int)$application['branch_id'] : null);
            $currentStatus = $application['status'];
            if (in_array($currentStatus, ['Rejected','Completed'], true) && $currentStatus !== $status) {
                db()->rollBack();
                respond(['error' => 'This application is closed and its status cannot be changed.'], 409);
            }
            if ($currentStatus === 'Approved' && !in_array($status, ['Approved','Completed'], true)) {
                db()->rollBack();
                respond(['error' => 'An approved application can only be marked completed.'], 409);
            }
            if ($status === 'Completed' && !in_array($currentStatus, ['Approved','Completed'], true)) {
                db()->rollBack();
                respond(['error' => 'Only an approved adoption can be marked completed.'], 409);
            }
            $petStmt = db()->prepare('SELECT status FROM pets WHERE id=? FOR UPDATE');
            $petStmt->execute([$application['pet_id']]);
            $petStatus = $petStmt->fetchColumn();
            if ($status === 'Approved' && $currentStatus !== 'Approved' && !in_array($petStatus, ['Available','Pending Adoption'], true)) {
                db()->rollBack();
                respond(['error' => 'This pet has already been adopted.'], 409);
            }
            $stmt = db()->prepare(
                'UPDATE adoption_applications
                 SET status=?,staff_remarks=CASE WHEN ? = \'\' THEN staff_remarks ELSE ? END,
                     reviewed_by=?,reviewed_at=NOW(),updated_at=NOW() WHERE id=?'
            );
            $stmt->execute([$status, $remarks, $remarks, $staff['id'], $id]);
            if ($currentStatus !== $status || $remarks !== '') {
                db()->prepare(
                    'INSERT INTO adoption_status_history (application_id,branch_id,from_status,to_status,changed_by,public_note)
                     VALUES (?,?,?,?,?,?)'
                )->execute([$id, $application['branch_id'], $currentStatus, $status, $staff['id'], $remarks ?: null]);
            }
            if ($status === 'Approved') {
                db()->prepare("UPDATE pets SET status='Adopted',updated_at=NOW() WHERE id=?")->execute([$application['pet_id']]);
                db()->prepare(
                    'INSERT INTO adoption_history (pet_id,branch_id,adopter_id,application_id,approved_by) VALUES (?,?,?,?,?)
                     ON CONFLICT (application_id) DO NOTHING'
                )->execute([$application['pet_id'], $application['branch_id'], $application['adopter_id'], $id, $staff['id']]);
                $others = db()->prepare(
                    "SELECT id,status FROM adoption_applications
                     WHERE pet_id=? AND id<>? AND status IN ('Pending','Under Review','For Interview') FOR UPDATE"
                );
                $others->execute([$application['pet_id'], $id]);
                foreach ($others->fetchAll() as $other) {
                    db()->prepare(
                        "UPDATE adoption_applications SET status='Rejected',staff_remarks='This pet has been adopted by another applicant.',
                         reviewed_by=?,reviewed_at=NOW(),updated_at=NOW() WHERE id=?"
                    )->execute([$staff['id'], $other['id']]);
                    db()->prepare(
                        "INSERT INTO adoption_status_history (application_id,branch_id,from_status,to_status,changed_by,public_note)
                         VALUES (?,?,?,'Rejected',?,'This pet has been adopted by another applicant.')"
                    )->execute([$other['id'], $application['branch_id'], $other['status'], $staff['id']]);
                }
            } elseif ($status === 'Rejected') {
                $other = db()->prepare("SELECT 1 FROM adoption_applications WHERE pet_id=? AND id<>? AND status IN ('Pending','Under Review','For Interview') LIMIT 1");
                $other->execute([$application['pet_id'], $id]);
                if (!$other->fetch()) {
                    db()->prepare("UPDATE pets SET status='Available',updated_at=NOW() WHERE id=? AND status='Pending Adoption'")->execute([$application['pet_id']]);
                }
            } elseif ($petStatus === 'Available') {
                db()->prepare("UPDATE pets SET status='Pending Adoption',updated_at=NOW() WHERE id=?")->execute([$application['pet_id']]);
            }
            log_activity((int)$staff['id'], 'APPLICATION_' . strtoupper(str_replace(' ', '_', $status)), "Application #$id");
            db()->commit();
        } catch (Throwable $e) {
            if (db()->inTransaction()) db()->rollBack();
            throw $e;
        }
        respond(['message' => 'Application status updated.']);

    case 'application-note':
        require_method('POST');
        $staff = require_role('staff', 'admin');
        $id = valid_id($_GET['id'] ?? $data['id'] ?? null);
        $note = application_text($data, 'note', 3000, 'Internal note');
        $pdo = db();
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare('SELECT status FROM adoption_applications WHERE id=? FOR UPDATE');
            $stmt->execute([$id]);
            $status = $stmt->fetchColumn();
            if ($status === false) {
                $pdo->rollBack();
                respond(['error' => 'Application not found.'], 404);
            }
            assert_application_branch_access($staff, $id);
            $pdo->prepare(
                'INSERT INTO adoption_status_history (application_id,branch_id,from_status,to_status,changed_by,internal_note)
                 VALUES (?,(SELECT branch_id FROM adoption_applications WHERE id=?),?,?,?,?)'
            )->execute([$id, $id, $status, $status, $staff['id'], $note]);
            $pdo->prepare('UPDATE adoption_applications SET updated_at=NOW() WHERE id=?')->execute([$id]);
            log_activity((int)$staff['id'], 'APPLICATION_NOTE_ADDED', "Application #$id");
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        respond(['message' => 'Internal note saved.'], 201);

    case 'application-interview':
        require_method('POST','PUT');
        $staff = require_role('staff', 'admin');
        $applicationId = valid_id($_GET['application_id'] ?? $data['application_id'] ?? null);
        $scheduledAt = $data['scheduled_at'] ?? '';
        if (!is_string($scheduledAt)) respond(['error' => 'Choose a valid interview date and time.'], 422);
        $interviewDate = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i', $scheduledAt);
        if ($interviewDate === false || $interviewDate->format('Y-m-d\TH:i') !== $scheduledAt) {
            respond(['error' => 'Choose a valid interview date and time.'], 422);
        }
        $assessment = application_text($data, 'assessment', 3000, 'Interview assessment', false);
        $interviewStatus = $data['interview_status'] ?? 'Scheduled';
        if (!is_string($interviewStatus) || !in_array($interviewStatus, ['Scheduled','Completed','Cancelled'], true)) {
            respond(['error' => 'Choose a valid interview status.'], 422);
        }
        $pdo = db();
        $pdo->beginTransaction();
        try {
            $exists = $pdo->prepare('SELECT id FROM adoption_applications WHERE id=? FOR UPDATE');
            $exists->execute([$applicationId]);
            if (!$exists->fetchColumn()) {
                $pdo->rollBack();
                respond(['error' => 'Application not found.'], 404);
            }
            assert_application_branch_access($staff, $applicationId);
            if ($method === 'POST') {
                    $stmt = $pdo->prepare(
                        'INSERT INTO adoption_interviews (application_id,branch_id,scheduled_at,assessment,interview_status,created_by)
                         VALUES (?,(SELECT branch_id FROM adoption_applications WHERE id=?),?,?,?,?) RETURNING id'
                    );
                    $stmt->execute([$applicationId, $applicationId, $interviewDate->format('Y-m-d H:i:s'), $assessment, $interviewStatus, $staff['id']]);
                $interviewId = (int)$stmt->fetchColumn();
            } else {
                $interviewId = valid_id($_GET['id'] ?? $data['id'] ?? null);
                $stmt = $pdo->prepare(
                    'UPDATE adoption_interviews SET scheduled_at=?,assessment=?,interview_status=?,updated_at=NOW()
                     WHERE id=? AND application_id=?'
                );
                $stmt->execute([$interviewDate->format('Y-m-d H:i:s'), $assessment, $interviewStatus, $interviewId, $applicationId]);
                if (!$stmt->rowCount()) {
                    $pdo->rollBack();
                    respond(['error' => 'Interview not found.'], 404);
                }
            }
            $pdo->prepare('UPDATE adoption_applications SET updated_at=NOW() WHERE id=?')->execute([$applicationId]);
            log_activity((int)$staff['id'], 'APPLICATION_INTERVIEW_UPDATED', "Application #$applicationId");
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        respond(['message' => 'Interview details saved.', 'interview_id' => $interviewId], $method === 'POST' ? 201 : 200);

    case 'application-document':
        require_method('GET');
        $user = require_login();
        $id = valid_id($_GET['id'] ?? null);
        $stmt = db()->prepare(
            'SELECT d.*,a.adopter_id,p.submission_owner_id FROM adoption_documents d
             JOIN adoption_applications a ON a.id=d.application_id
             JOIN pets p ON p.id=a.pet_id WHERE d.id=?'
        );
        $stmt->execute([$id]);
        $document = $stmt->fetch();
        if (!$document) {
            respond(['error' => 'Document not found.'], 404);
        }
        $isApplicant = $user['role'] === 'adopter' &&
            (int)$document['adopter_id'] === (int)$user['id'];
        $isStaff = is_staff_user($user);
        if ($isStaff) assert_application_branch_access($user, (int)$document['application_id']);
        if (!$isApplicant && !$isStaff) {
            respond(['error' => 'Document not found.'], 404);
        }
        if (!preg_match('/^app_[a-f0-9]{48}\.(jpg|png|pdf)$/', $document['storage_name'])) {
            respond(['error' => 'Document not found.'], 404);
        }
        $directory = private_document_directory();
        $path = realpath($directory . DIRECTORY_SEPARATOR . $document['storage_name']);
        if ($path === false || !is_file($path) || !str_starts_with($path, $directory . DIRECTORY_SEPARATOR)) {
            respond(['error' => 'Document not found.'], 404);
        }
        $downloadName = preg_replace('/[^A-Za-z0-9._ -]/', '_', $document['original_name']) ?: 'document';
        $disposition = ($_GET['download'] ?? '') === '1' ? 'attachment' : 'inline';
        header('Content-Type: ' . $document['mime_type']);
        header('Content-Disposition: ' . $disposition . '; filename="' . str_replace('"', '', $downloadName) . '"; filename*=UTF-8\'\'' . rawurlencode($document['original_name']));
        header('Content-Length: ' . filesize($path));
        header('Cache-Control: private, no-store, max-age=0');
        header('X-Content-Type-Options: nosniff');
        header("Content-Security-Policy: sandbox; default-src 'none'");
        readfile($path);
        exit;

    case 'health':
        $petId = valid_id($_GET['pet_id'] ?? $data['pet_id'] ?? null);
        $petBranch = db()->prepare(
            'SELECT p.branch_id,b.is_active FROM pets p JOIN branches b ON b.id=p.branch_id
             WHERE p.id=? AND p.deleted_at IS NULL'
        );
        $petBranch->execute([$petId]);
        $healthBranch = $petBranch->fetch();
        if (!$healthBranch) respond(['error' => 'Pet not found.'], 404);
        $healthBranchId = (int)$healthBranch['branch_id'];
        if ($method === 'GET') {
            $viewer = current_user();
            if ($viewer && is_staff_user($viewer)) assert_branch_access($viewer, (int)$healthBranchId);
            elseif (!bool_value($healthBranch['is_active'])) respond(['error' => 'Pet not found.'], 404);
            $stmt = db()->prepare('SELECT id,pet_id,record_type,title,notes,record_date,next_due_date,veterinarian FROM pet_health_records WHERE pet_id=? ORDER BY record_date DESC');
            $stmt->execute([$petId]);
            respond(['records' => $stmt->fetchAll()]);
        }
        $staff = require_role('staff', 'admin');
        assert_branch_access($staff, (int)$healthBranchId);
        if ($method === 'POST') {
            $type = clean((string)($data['record_type'] ?? ''));
            $title = required_text($data, 'title', 120, 'Record title');
            $date = clean((string)($data['record_date'] ?? ''));
            if (!in_array($type, ['Vaccination','Medical','Checkup','Treatment'], true) ||
                !valid_date($date) || (!empty($data['next_due_date']) && !valid_date((string)$data['next_due_date']))) {
                respond(['error' => 'Choose a valid record type and date.'], 422);
            }
            $stmt = db()->prepare(
                'INSERT INTO pet_health_records (pet_id,branch_id,record_type,title,notes,record_date,next_due_date,veterinarian,created_by)
                 VALUES (?,?,?,?,?,?,?,?,?)'
            );
            $stmt->execute([
                $petId, $healthBranchId, $type, $title, clean((string)($data['notes'] ?? '')), $date,
                !empty($data['next_due_date']) ? $data['next_due_date'] : null,
                clean((string)($data['veterinarian'] ?? '')), $staff['id'],
            ]);
            log_activity((int)$staff['id'], 'HEALTH_RECORD_ADDED', "Pet #$petId");
            respond(['message' => 'Health record saved.'], 201);
        }
        respond(['error' => 'Method not allowed.'], 405);

    case 'health-record':
        require_method('DELETE');
        $staff = require_role('staff', 'admin');
        $id = valid_id($_GET['id'] ?? null);
        $record = db()->prepare(
            'SELECT h.branch_id FROM pet_health_records h WHERE h.id=?'
        );
        $record->execute([$id]);
        $recordBranchId = $record->fetchColumn();
        if ($recordBranchId === false) respond(['error' => 'Health record not found.'], 404);
        assert_branch_access($staff, $recordBranchId === null ? null : (int)$recordBranchId);
        $stmt = db()->prepare('DELETE FROM pet_health_records WHERE id=?');
        $stmt->execute([$id]);
        if (!$stmt->rowCount()) respond(['error' => 'Health record not found.'], 404);
        respond(['message' => 'Health record deleted.']);

    case 'users':
        $admin = require_role('admin', 'branch_admin');
        if ($method === 'GET') {
            if ($admin['role'] === 'admin') {
                $stmt = db()->query(
                    'SELECT u.id,u.full_name,u.email,u.phone,u.address,u.role,u.is_active,u.branch_id,
                            b.name AS branch_name,u.created_at
                     FROM users u LEFT JOIN branches b ON b.id=u.branch_id ORDER BY u.created_at DESC'
                );
            } else {
                assert_branch_access($admin, (int)$admin['branch_id']);
                $stmt = db()->prepare(
                    "SELECT u.id,u.full_name,u.email,u.phone,u.address,u.role,u.is_active,u.branch_id,
                            b.name AS branch_name,u.created_at
                     FROM users u LEFT JOIN branches b ON b.id=u.branch_id
                     WHERE u.branch_id=? AND u.role IN ('staff','investigator') ORDER BY u.role,u.created_at DESC"
                );
                $stmt->execute([(int)$admin['branch_id']]);
            }
            respond(['users' => $stmt->fetchAll()]);
        }
        require_method('PUT', 'POST');
        $id = valid_id($_GET['id'] ?? $data['id'] ?? null);
        if ($admin['role'] === 'admin' && $id === (int)$admin['id']) {
            respond(['error' => 'You cannot change your own account here.'], 422);
        }
        $targetStmt = db()->prepare('SELECT role,branch_id FROM users WHERE id=?');
        $targetStmt->execute([$id]);
        $target = $targetStmt->fetch();
        if (!$target) respond(['error' => 'User not found.'], 404);
        if ($admin['role'] === 'branch_admin') {
            assert_branch_access($admin, (int)$admin['branch_id']);
            if (!in_array($target['role'], ['staff','investigator'], true) ||
                (int)$target['branch_id'] !== (int)$admin['branch_id']) {
                respond(['error' => 'You may only manage staff assigned to your branch.'], 404);
            }
            $role = $target['role'];
            $branchId = (int)$admin['branch_id'];
        } else {
            $role = clean((string)($data['role'] ?? $target['role']));
            if (!in_array($role, ['adopter','staff','investigator','branch_admin','admin'], true)) {
                respond(['error' => 'Choose a valid role.'], 422);
            }
            $branchId = branch_id_from($data, $admin, in_array($role, ['staff','investigator','branch_admin'], true));
            if ($role === 'admin') $branchId = null;
        }
        $isActive = filter_var($data['is_active'] ?? true, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
        if ($isActive === null) respond(['error' => 'Choose a valid account access status.'], 422);
        $pdo = db();
        $pdo->beginTransaction();
        try {
            if ($role === 'branch_admin' && $branchId !== null) {
                $pdo->prepare(
                    "UPDATE users SET role='staff' WHERE branch_id=? AND role='branch_admin' AND id<>?"
                )->execute([$branchId, $id]);
                $pdo->prepare(
                    'UPDATE branches SET administrator_id=NULL WHERE id=? AND administrator_id<>?'
                )->execute([$branchId, $id]);
            }
            $stmt = $pdo->prepare('UPDATE users SET role=?,branch_id=?,is_active=? WHERE id=?');
            $stmt->execute([$role, $branchId, $isActive ? 'true' : 'false', $id]);
            $pdo->prepare('UPDATE branches SET administrator_id=NULL WHERE administrator_id=?')->execute([$id]);
            if ($role === 'branch_admin' && $branchId !== null) {
                $pdo->prepare('UPDATE branches SET administrator_id=? WHERE id=?')->execute([$id, $branchId]);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        if (!$stmt->rowCount()) respond(['error' => 'User not found or no changes were made.'], 404);
        log_activity((int)$admin['id'], 'USER_UPDATED', "User #$id role=$role");
        respond(['message' => 'User account updated.']);

    case 'branches':
        if ($method === 'GET') {
            $viewer = current_user();
            if (!$viewer || $viewer['role'] === 'adopter') {
                $stmt = db()->query(
                    'SELECT id,name,address,phone,email,latitude,longitude,map_address,place_id
                     FROM branches WHERE is_active=TRUE ORDER BY name'
                );
                $branchRows = $stmt->fetchAll();
                foreach ($branchRows as &$branch) {
                    $branch['id'] = (int)$branch['id'];
                    if (array_key_exists('administrator_id', $branch) && $branch['administrator_id'] !== null) {
                        $branch['administrator_id'] = (int)$branch['administrator_id'];
                    }
                    if (array_key_exists('is_active', $branch)) $branch['is_active'] = bool_value($branch['is_active']);
                    foreach (['pet_count','application_count','rehoming_count'] as $countKey) {
                        if (isset($branch[$countKey])) $branch[$countKey] = (int)$branch[$countKey];
                    }
                }
                unset($branch);
                respond(['branches' => $branchRows]);
            }
            if (in_array($viewer['role'], ['branch_admin','staff','investigator'], true)) {
                assert_branch_access($viewer, (int)$viewer['branch_id']);
                $stmt = db()->prepare(
                    'SELECT b.id,b.name,b.address,b.phone,b.email,b.latitude,b.longitude,b.map_address,b.place_id,
                            b.is_active,b.created_at,
                            u.full_name AS administrator_name,
                            (SELECT COUNT(*) FROM pets p WHERE p.branch_id=b.id AND p.deleted_at IS NULL)::int AS pet_count,
                            (SELECT COUNT(*) FROM adoption_applications a WHERE a.branch_id=b.id)::int AS application_count,
                            (SELECT COUNT(*) FROM pets p WHERE p.branch_id=b.id AND p.submission_owner_id IS NOT NULL AND p.deleted_at IS NULL)::int AS rehoming_count
                     FROM branches b LEFT JOIN users u ON u.id=b.administrator_id WHERE b.id=?'
                );
                $stmt->execute([(int)$viewer['branch_id']]);
            } else {
                require_role('admin');
                $stmt = db()->query(
                    'SELECT b.id,b.name,b.address,b.phone,b.email,b.latitude,b.longitude,b.map_address,b.place_id,
                            b.administrator_id,b.is_active,b.created_at,
                            u.full_name AS administrator_name,
                            (SELECT COUNT(*) FROM pets p WHERE p.branch_id=b.id AND p.deleted_at IS NULL)::int AS pet_count,
                            (SELECT COUNT(*) FROM adoption_applications a WHERE a.branch_id=b.id)::int AS application_count,
                            (SELECT COUNT(*) FROM pets p WHERE p.branch_id=b.id AND p.submission_owner_id IS NOT NULL AND p.deleted_at IS NULL)::int AS rehoming_count
                     FROM branches b LEFT JOIN users u ON u.id=b.administrator_id ORDER BY b.created_at DESC'
                );
            }
            $branchRows = $stmt->fetchAll();
            foreach ($branchRows as &$branch) {
                $branch['id'] = (int)$branch['id'];
                if (array_key_exists('administrator_id', $branch) && $branch['administrator_id'] !== null) {
                    $branch['administrator_id'] = (int)$branch['administrator_id'];
                }
                if (array_key_exists('is_active', $branch)) $branch['is_active'] = bool_value($branch['is_active']);
                foreach (['pet_count','application_count','rehoming_count'] as $countKey) {
                    if (isset($branch[$countKey])) $branch[$countKey] = (int)$branch[$countKey];
                }
            }
            unset($branch);
            respond(['branches' => $branchRows]);
        }
        $viewer = require_role('admin');
        require_method('POST', 'PUT');
        $name = required_text($data, 'name', 120, 'Branch name');
        $address = required_text($data, 'address', 500, 'Branch address');
        $phone = required_text($data, 'phone', 30, 'Contact number');
        if (!preg_match('/^\+?[\d\s().-]{7,30}$/', $phone) || preg_match_all('/\d/', $phone) < 7) {
            respond(['error' => 'Enter a valid branch contact number.'], 422);
        }
        $email = strtolower(clean((string)($data['email'] ?? '')));
        if (strlen($email) > 150 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            respond(['error' => 'Enter a valid branch email address.'], 422);
        }
        [$latitude, $longitude, $mapAddress, $placeId] = branch_location_values($data);
        if ($method === 'POST') {
            $stmt = db()->prepare(
                'INSERT INTO branches (name,address,phone,email,latitude,longitude,map_address,place_id)
                 VALUES (?,?,?,?,?,?,?,?) RETURNING id'
            );
            try {
                $stmt->execute([$name, $address, $phone, $email, $latitude, $longitude, $mapAddress, $placeId]);
            } catch (PDOException $e) {
                if ($e->getCode() === '23505') respond(['error' => 'A branch with that name or email already exists.'], 409);
                throw $e;
            }
            $id = (int)$stmt->fetchColumn();
            log_activity((int)$viewer['id'], 'BRANCH_CREATED', "Branch #$id · $name");
            respond(['message' => 'Branch created.', 'id' => $id], 201);
        }
        $id = valid_id($_GET['id'] ?? $data['id'] ?? null);
        $isActive = filter_var($data['is_active'] ?? true, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
        if ($isActive === null) respond(['error' => 'Choose a valid branch status.'], 422);
        $administratorId = isset($data['administrator_id']) && $data['administrator_id'] !== ''
            ? valid_id($data['administrator_id'])
            : null;
        $pdo = db();
        $pdo->beginTransaction();
        try {
            if ($administratorId !== null) {
                $adminCheck = $pdo->prepare("SELECT branch_id,role FROM users WHERE id=? AND is_active=TRUE");
                $adminCheck->execute([$administratorId]);
                $assignedAdmin = $adminCheck->fetch();
                if (!$assignedAdmin || !in_array($assignedAdmin['role'], ['staff','branch_admin'], true)) {
                    $pdo->rollBack();
                    respond(['error' => 'Choose an active staff member as the branch administrator.'], 422);
                }
                $pdo->prepare(
                    "UPDATE users SET role='staff' WHERE branch_id=? AND role='branch_admin' AND id<>?"
                )->execute([$id, $administratorId]);
                $pdo->prepare(
                    'UPDATE branches SET administrator_id=NULL WHERE id=? AND administrator_id<>?'
                )->execute([$id, $administratorId]);
                if ($assignedAdmin['role'] !== 'branch_admin') {
                    $pdo->prepare("UPDATE users SET role='branch_admin',branch_id=? WHERE id=?")->execute([$id, $administratorId]);
                } elseif ((int)$assignedAdmin['branch_id'] !== $id) {
                    $pdo->rollBack();
                    respond(['error' => 'This administrator is assigned to another branch.'], 409);
                }
            }
            $stmt = $pdo->prepare(
                'UPDATE branches SET name=?,address=?,phone=?,email=?,latitude=?,longitude=?,map_address=?,place_id=?,
                 administrator_id=?,is_active=?,updated_at=NOW() WHERE id=?'
            );
            $stmt->execute([$name, $address, $phone, $email, $latitude, $longitude, $mapAddress, $placeId, $administratorId,
                $isActive ? 'true' : 'false', $id]);
            if (!$stmt->rowCount()) {
                $pdo->rollBack();
                respond(['error' => 'Branch not found or no changes were made.'], 404);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        log_activity((int)$viewer['id'], 'BRANCH_UPDATED', "Branch #$id · $name");
        respond(['message' => 'Branch updated.']);

    case 'analytics':
        require_method('GET');
        require_role('admin');
        $filters = analytics_request_filters();
        $pdo = db();
        $pdo->beginTransaction();
        $pdo->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        $analytics = analytics_data($pdo, $filters);
        $legacyTotals = $analytics['all_time_totals'];
        $analytics['totals']['users'] = $legacyTotals['registered_users'];
        $analytics['totals']['pets'] = $legacyTotals['total_pets'];
        $analytics['totals']['applications'] = $legacyTotals['total_applications'];
        $analytics['totals']['adoptions'] = $legacyTotals['recorded_adoptions'];
        $analytics['users_by_role'] = $pdo->query(
            'SELECT role,COUNT(*)::int AS count FROM users GROUP BY role ORDER BY role'
        )->fetchAll();
        $analytics['pets_by_status'] = $pdo->query(
            'SELECT status,COUNT(*)::int AS count FROM pets WHERE deleted_at IS NULL GROUP BY status ORDER BY status'
        )->fetchAll();
        $analytics['pets_by_type'] = $pdo->query(
            'SELECT type,COUNT(*)::int AS count FROM pets WHERE deleted_at IS NULL GROUP BY type ORDER BY type'
        )->fetchAll();
        $analytics['applications_by_status'] = $pdo->query(
            'SELECT status,COUNT(*)::int AS count FROM adoption_applications GROUP BY status ORDER BY status'
        )->fetchAll();
        $analytics['monthly'] = $pdo->query(
            "WITH months AS (
                SELECT generate_series(
                    date_trunc('month', CURRENT_DATE) - INTERVAL '5 months',
                    date_trunc('month', CURRENT_DATE),
                    INTERVAL '1 month'
                ) AS month_start
             ),
             application_totals AS (
                SELECT date_trunc('month', created_at) AS month_start, COUNT(*)::int AS count
                FROM adoption_applications
                WHERE created_at >= date_trunc('month', CURRENT_DATE) - INTERVAL '5 months'
                GROUP BY 1
             ),
             adoption_totals AS (
                SELECT date_trunc('month', adoption_date) AS month_start, COUNT(DISTINCT pet_id)::int AS count
                FROM adoption_history
                WHERE adoption_date >= (date_trunc('month', CURRENT_DATE) - INTERVAL '5 months')::date
                GROUP BY 1
             )
             SELECT to_char(months.month_start, 'YYYY-MM') AS month,
                    COALESCE(application_totals.count, 0)::int AS applications,
                    COALESCE(adoption_totals.count, 0)::int AS adoptions
             FROM months
             LEFT JOIN application_totals USING (month_start)
             LEFT JOIN adoption_totals USING (month_start)
             ORDER BY months.month_start"
        )->fetchAll();
        foreach ($analytics['monthly'] as &$month) {
            $month['applications'] = (int)$month['applications'];
            $month['adoptions'] = (int)$month['adoptions'];
        }
        unset($month);
        $pdo->commit();
        respond(['analytics' => $analytics]);

    case 'analytics-report':
        require_method('GET');
        require_role('admin');
        $filters = analytics_request_filters();
        $pdo = db();
        $pdo->beginTransaction();
        $pdo->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        $report = analytics_report_data($pdo, $filters);
        $pdo->commit();
        respond(['report' => $report]);

    case 'stats':
        $staff = require_role('staff', 'admin');
        $branchFilter = '';
        $params = [];
        if ($staff['role'] !== 'admin') {
            [$branchClause, $params] = branch_scope_sql($staff, 'branch_id');
            $branchFilter = $branchClause;
        }
        $petWhere = $branchFilter === '' ? '' : " AND $branchFilter";
        $applicationWhere = $branchFilter === '' ? '' : " AND $branchFilter";
        $adoptionWhere = $branchFilter === '' ? '' : " AND $branchFilter";
        $adopterCount = $staff['role'] === 'admin'
            ? "(SELECT COUNT(*) FROM users WHERE role='adopter')"
            : '(SELECT COUNT(DISTINCT adopter_id) FROM adoption_applications WHERE branch_id=?)';
        $sql = "SELECT (SELECT COUNT(*) FROM pets WHERE deleted_at IS NULL$petWhere) AS pets,
                       (SELECT COUNT(*) FROM pets WHERE deleted_at IS NULL AND status='Available'$petWhere) AS available,
                       (SELECT COUNT(*) FROM adoption_applications WHERE status IN ('Pending','Under Review')$applicationWhere) AS open_applications,
                       (SELECT COUNT(*) FROM adoption_history WHERE TRUE$adoptionWhere) AS adoptions,
                       $adopterCount AS adopters";
        $countParams = $staff['role'] === 'admin'
            ? []
            : array_merge($params, $params, $params, $params, [(int)$staff['branch_id']]);
        $stmt = db()->prepare($sql);
        $stmt->execute($countParams);
        $counts = $stmt->fetch();
        $counts = array_map('intval', $counts);
        respond(['stats' => $counts]);

    case 'activity':
        $viewer = require_role('admin', 'branch_admin');
        $date = $_GET['date'] ?? '';
        if (!is_string($date) || ($date !== '' && !valid_date($date))) {
            respond(['error' => 'Choose a valid activity date.'], 422);
        }
        $requestedPage = filter_var(
            $_GET['page'] ?? 1,
            FILTER_VALIDATE_INT,
            ['options' => ['min_range' => 1]]
        );
        if ($requestedPage === false) {
            respond(['error' => 'Page must be a positive whole number.'], 422);
        }

        $where = '';
        $params = [];
        if ($viewer['role'] === 'branch_admin') {
            [$branchClause, $branchParams] = branch_scope_sql($viewer, 'l.branch_id');
            $where = "WHERE $branchClause";
            $params = $branchParams;
        }
        if ($date !== '') {
            $where .= ($where === '' ? 'WHERE ' : ' AND ') .
                "l.created_at >= CAST(? AS DATE)
                 AND l.created_at < CAST(? AS DATE) + INTERVAL '1 day'";
            array_push($params, $date, $date);
        }

        $count = db()->prepare("SELECT COUNT(*) FROM activity_logs l $where");
        $count->execute($params);
        $total = (int)$count->fetchColumn();
        $perPage = 20;
        $totalPages = max(1, (int)ceil($total / $perPage));
        $pageNumber = min((int)$requestedPage, $totalPages);
        $offset = ($pageNumber - 1) * $perPage;

        $stmt = db()->prepare(
            "SELECT l.id,l.action,l.details,l.created_at,u.full_name FROM activity_logs l
             LEFT JOIN users u ON u.id=l.user_id $where
             ORDER BY l.created_at DESC,l.id DESC LIMIT ? OFFSET ?"
        );
        $stmt->execute([...$params, $perPage, $offset]);
        respond([
            'activity' => $stmt->fetchAll(),
            'pagination' => [
                'date' => $date,
                'page' => $pageNumber,
                'per_page' => $perPage,
                'total' => $total,
                'total_pages' => $totalPages,
            ],
        ]);

    case 'history':
        $historyUser = require_login();
        $sql = 'SELECT h.*,p.name AS pet_name,p.photo,u.full_name AS adopter_name
                FROM adoption_history h JOIN pets p ON p.id=h.pet_id JOIN users u ON u.id=h.adopter_id';
        $historyParams = [];
        if ($historyUser['role'] === 'adopter') {
            $sql .= ' WHERE h.adopter_id=?';
            $historyParams[] = (int)$historyUser['id'];
        } elseif ($historyUser['role'] !== 'admin') {
            [$branchClause, $branchParams] = branch_scope_sql($historyUser, 'h.branch_id');
            $sql .= " WHERE $branchClause";
            array_push($historyParams, ...$branchParams);
        }
        $sql .= ' ORDER BY h.adoption_date DESC';
        $stmt = db()->prepare($sql);
        $stmt->execute($historyParams);
        respond(['history' => $stmt->fetchAll()]);

    default:
        respond(['error' => 'Unknown action.'], 404);
}
