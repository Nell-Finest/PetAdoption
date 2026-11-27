<?php
$safeName = htmlspecialchars($recipientName, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
$safeCode = htmlspecialchars($verificationCode, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
$isEmailChange = $verificationPurpose === 'email_change';
?>
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title><?= $isEmailChange ? 'Verify your new email' : 'Verify your Happy Tails account' ?></title>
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
          <h1 style="margin:0 0 16px;font-family:Georgia,serif;font-size:28px;color:#294936"><?= $isEmailChange ? 'Confirm your new email' : 'Welcome, ' . $safeName . '!' ?></h1>
          <p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:#68736a"><?= $isEmailChange
            ? 'Enter this code to verify the new email address on your Happy Tails account.'
            : 'Please verify your email address to activate your account and join the Happy Tails community.' ?></p>
          <div style="padding:21px 12px;border-radius:12px;background:#f2f6ef;text-align:center">
            <div style="margin-bottom:8px;font-size:11px;font-weight:700;letter-spacing:1.5px;color:#68736a">YOUR VERIFICATION CODE</div>
            <div style="font-size:36px;font-weight:700;letter-spacing:10px;color:#356a4c"><?= $safeCode ?></div>
          </div>
          <p style="margin:20px 0 8px;font-size:13px;line-height:1.6;color:#68736a">This code expires in <strong>5 minutes</strong>. <?= $isEmailChange
            ? 'Enter it on the verification page to update your account email.'
            : 'Enter it on the email verification page to complete registration.' ?></p>
          <p style="margin:0;font-size:13px;line-height:1.6;color:#68736a"><strong>Security reminder:</strong> Never share this code with anyone. Happy Tails staff will never ask you for it.</p>
        </td>
      </tr>
      <tr>
        <td style="padding:18px 32px;border-top:1px solid #e8ece5;text-align:center;font-size:11px;color:#879188"><?= $isEmailChange
          ? 'If you did not request this change, you can safely ignore this message.'
          : 'If you did not create an account, you can safely ignore this message.' ?></td>
      </tr>
    </table>
  </body>
</html>
