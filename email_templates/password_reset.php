<?php
$safeName = htmlspecialchars($recipientName, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
$safeCode = $recoveryCode === null
    ? ''
    : htmlspecialchars($recoveryCode, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
$isPasswordChanged = $emailType === 'password_changed';
?>
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title><?= $isPasswordChanged ? 'Password changed' : 'Reset your password' ?></title>
  </head>
  <body style="margin:0;padding:24px;background:#f2f2ec;font-family:Arial,Helvetica,sans-serif;color:#344739">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#fff;border-radius:18px;overflow:hidden">
      <tr>
        <td style="padding:30px 32px;background:#356a4c;color:#fff;text-align:center">
          <div style="font-size:23px;font-weight:700;letter-spacing:.3px">Happy Tails</div>
          <div style="margin-top:5px;font-size:10px;letter-spacing:2px">PET ADOPTION SYSTEM</div>
        </td>
      </tr>
      <tr>
        <td style="padding:36px 32px 28px">
          <h1 style="margin:0 0 16px;font-family:Georgia,serif;font-size:28px;color:#294936"><?= $isPasswordChanged ? 'Your password was changed' : 'Reset your password' ?></h1>
          <p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:#68736a">Hello <?= $safeName ?>, <?= $isPasswordChanged
            ? 'the password for your Happy Tails account has been changed.'
            : 'use the verification code below to reset your Happy Tails account password.' ?></p>
          <?php if (!$isPasswordChanged): ?>
            <div style="padding:21px 12px;border-radius:12px;background:#f2f6ef;text-align:center">
              <div style="margin-bottom:8px;font-size:11px;font-weight:700;letter-spacing:1.5px;color:#68736a">PASSWORD RESET CODE</div>
              <div style="font-size:36px;font-weight:700;letter-spacing:10px;color:#356a4c"><?= $safeCode ?></div>
            </div>
            <p style="margin:20px 0 8px;font-size:13px;line-height:1.6;color:#68736a">This code expires in <strong>5 minutes</strong> and can only be used once.</p>
          <?php endif; ?>
          <p style="margin:0;font-size:13px;line-height:1.6;color:#68736a"><strong>Security notice:</strong> If you did not request or make this change, contact the shelter immediately. Never share a verification code with anyone.</p>
        </td>
      </tr>
    </table>
  </body>
</html>
