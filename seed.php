<?php
// Run once from the command line: php seed.php
// Creates demonstration admin/staff accounts and sample adoptable pets.
if (php_sapi_name() !== 'cli') { exit('CLI only'); }
require __DIR__ . '/bootstrap.php';

$accounts = [
    ['System Admin',  'admin@petadopt.test', 'Admin@12345', 'admin'],
    ['Shelter Staff', 'staff@petadopt.test', 'Staff@12345', 'staff'],
];
$mainBranchId = db()->query("SELECT id FROM branches WHERE name='Main Branch'")->fetchColumn();
if ($mainBranchId === false) {
    throw new RuntimeException('The Main Branch is missing. Run the current schema or multi-branch migration first.');
}
$st = db()->prepare(
    'INSERT INTO users (full_name,email,password_hash,role,branch_id,is_active,is_verified,email_verified_at)
     VALUES (?,?,?,?,?,TRUE,TRUE,NOW())
     ON CONFLICT (email) DO NOTHING');
foreach ($accounts as [$n,$e,$p,$r]) {
    $branchId = $r === 'staff' ? (int)$mainBranchId : null;
    $st->execute([$n, $e, password_hash($p, PASSWORD_DEFAULT), $r, $branchId]);
    echo "Seeded $r: $e\n";
}

$staffStmt = db()->prepare("SELECT id FROM users WHERE email = 'staff@petadopt.test'");
$staffStmt->execute();
$staffId = (int)$staffStmt->fetchColumn();
db()->prepare('UPDATE users SET branch_id=? WHERE id=?')->execute([(int)$mainBranchId, $staffId]);
if ((int)db()->query('SELECT COUNT(*) FROM pets')->fetchColumn() === 0) {
    $pets = [
        ['Milo','Dog','Mixed breed',10,'Male','Medium','Golden','A cheerful young pup who loves walks and meeting new friends.','Healthy and up to date on routine care.','https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=900&q=85'],
        ['Luna','Cat','Domestic shorthair',18,'Female','Small','Gray','A gentle lap cat who enjoys sunny windows and quiet afternoons.','Recently had a routine wellness check.','https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?auto=format&fit=crop&w=900&q=85'],
        ['Biscuit','Dog','Beagle mix',30,'Female','Medium','Tricolor','Curious, affectionate, and always ready for a sniff-filled adventure.','Vaccination records available from the shelter.','https://images.unsplash.com/photo-1505628346881-b72b27e84530?auto=format&fit=crop&w=900&q=85'],
        ['Poppy','Rabbit','Mini lop',8,'Female','Small','White and brown','A sweet little rabbit who is happiest with a cozy place to explore.','Shelter team can share care notes during your visit.','https://images.unsplash.com/photo-1585110396000-c9ffd4e4b308?auto=format&fit=crop&w=900&q=85'],
    ];
    $petStmt = db()->prepare(
        'INSERT INTO pets (name,type,breed,age_months,gender,size,color,description,health_info,photo,created_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)'
    );
    foreach ($pets as $pet) {
        $petStmt->execute([...$pet, $staffId]);
    }
    echo "Seeded " . count($pets) . " sample pets.\n";
}
