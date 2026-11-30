import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/auth_controller.dart';
import '../widgets/app_widgets.dart';
import '../widgets/otp_input.dart';

class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key});

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _address = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  bool _registering = false;
  bool _busy = false;
  bool _terms = false;
  bool _obscure = true;
  bool _confirmObscure = true;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _phone.dispose();
    _address.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _error = null);
    if (!_formKey.currentState!.validate()) return;
    if (_registering && !_terms) {
      setState(
        () => _error = 'Accept the Terms and Conditions to create an account.',
      );
      return;
    }
    setState(() => _busy = true);
    try {
      final auth = context.read<AuthController>();
      if (_registering) {
        await auth.register({
          'full_name': _name.text.trim(),
          'email': _email.text.trim(),
          'phone': _phone.text.trim(),
          'address': _address.text.trim(),
          'password': _password.text,
          'confirm_password': _confirm.text,
          'terms_accepted': 'true',
        });
        if (!mounted) return;
        await Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => const VerifyEmailScreen()),
        );
        if (mounted) setState(() => _registering = false);
      } else {
        await auth.login(_email.text.trim(), _password.text);
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _openVerification() async {
    final email = _email.text.trim();
    if (!email.contains('@')) {
      setState(() => _error = 'Enter your email address first.');
      return;
    }
    context.read<AuthController>().beginVerification(email);
    await Navigator.of(
      context,
    ).push(MaterialPageRoute<void>(builder: (_) => const VerifyEmailScreen()));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(22),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Form(
                  key: _formKey,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const BrandMark(),
                      const SizedBox(height: 28),
                      Text(
                        _registering ? 'Create your account' : 'Welcome back',
                        style: Theme.of(context).textTheme.headlineSmall
                            ?.copyWith(fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        _registering
                            ? 'Join a community helping pets find loving homes.'
                            : 'Sign in to continue to Happy Tails.',
                        style: const TextStyle(color: Colors.black54),
                      ),
                      const SizedBox(height: 22),
                      if (_error != null)
                        InlineMessage(
                          message: _error!,
                          actionLabel:
                              !_registering &&
                                  _error!.toLowerCase().contains('verify')
                              ? 'Enter verification code'
                              : null,
                          onAction:
                              !_registering &&
                                  _error!.toLowerCase().contains('verify')
                              ? _openVerification
                              : null,
                        ),
                      if (_registering) ...[
                        _field(
                          _name,
                          'Full name',
                          validator: (value) =>
                              value == null || value.trim().isEmpty
                              ? 'Enter your full name.'
                              : null,
                        ),
                        const SizedBox(height: 13),
                      ],
                      _field(
                        _email,
                        'Email address',
                        keyboardType: TextInputType.emailAddress,
                        validator: (value) {
                          if (value == null || !value.contains('@')) {
                            return 'Enter a valid email address.';
                          }
                          return null;
                        },
                      ),
                      if (_registering) ...[
                        const SizedBox(height: 13),
                        _field(
                          _phone,
                          'Contact number',
                          keyboardType: TextInputType.phone,
                          inputFormatters: [PhilippinePhoneInputFormatter()],
                          helperText:
                              'Numbers starting with 09 are converted to +63.',
                          validator: (value) {
                            if (value == null ||
                                !RegExp(r'^\+\d{1,4}(?:[\s().-]*\d){4,14}$')
                                    .hasMatch(value.trim())) {
                              return 'Enter a valid number with country code, e.g. +639171234567.';
                            }
                            return null;
                          },
                        ),
                        const SizedBox(height: 13),
                        _field(_address, 'Address (optional)', required: false),
                      ],
                      const SizedBox(height: 13),
                      _field(
                        _password,
                        'Password',
                        obscure: _obscure,
                        suffix: IconButton(
                          tooltip: _obscure ? 'Show password' : 'Hide password',
                          onPressed: () => setState(() => _obscure = !_obscure),
                          icon: Icon(
                            _obscure
                                ? Icons.visibility_outlined
                                : Icons.visibility_off_outlined,
                          ),
                        ),
                        validator: (value) {
                          if (value == null || value.length < 8) {
                            return 'Use at least 8 characters.';
                          }
                          return null;
                        },
                      ),
                      if (_registering) ...[
                        const SizedBox(height: 13),
                        _field(
                          _confirm,
                          'Confirm password',
                          obscure: _confirmObscure,
                          suffix: IconButton(
                            tooltip: _confirmObscure
                                ? 'Show password'
                                : 'Hide password',
                            onPressed: () => setState(
                              () => _confirmObscure = !_confirmObscure,
                            ),
                            icon: Icon(
                              _confirmObscure
                                  ? Icons.visibility_outlined
                                  : Icons.visibility_off_outlined,
                            ),
                          ),
                          validator: (value) => value != _password.text
                              ? 'Passwords do not match.'
                              : null,
                        ),
                        const SizedBox(height: 4),
                        CheckboxListTile(
                          contentPadding: EdgeInsets.zero,
                          value: _terms,
                          onChanged: (value) =>
                              setState(() => _terms = value ?? false),
                          title: const Text(
                            'I accept the Terms and Conditions.',
                            style: TextStyle(fontSize: 13),
                          ),
                          controlAffinity: ListTileControlAffinity.leading,
                        ),
                      ],
                      const SizedBox(height: 8),
                      FilledButton(
                        onPressed: _busy ? null : _submit,
                        child: _busy
                            ? const SizedBox(
                                width: 21,
                                height: 21,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Colors.white,
                                ),
                              )
                            : Text(_registering ? 'Create Account' : 'Sign In'),
                      ),
                      if (!_registering)
                        Align(
                          alignment: Alignment.center,
                          child: TextButton(
                            onPressed: _openVerification,
                            child: const Text(
                              'Already registered? Verify email',
                            ),
                          ),
                        ),
                      const SizedBox(height: 8),
                      Center(
                        child: TextButton(
                          onPressed: () => setState(() {
                            _registering = !_registering;
                            _error = null;
                          }),
                          child: Text(
                            _registering
                                ? 'Already have an account? Sign in'
                                : 'New to Happy Tails? Create an account',
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );

  Widget _field(
    TextEditingController controller,
    String label, {
    String? Function(String?)? validator,
    TextInputType? keyboardType,
    bool obscure = false,
    bool required = true,
    Widget? suffix,
    String? helperText,
    List<TextInputFormatter>? inputFormatters,
  }) => TextFormField(
    controller: controller,
    keyboardType: keyboardType,
    inputFormatters: inputFormatters,
    obscureText: obscure,
    validator:
        validator ??
        (required
            ? (value) => value == null || value.trim().isEmpty
                  ? 'This field is required.'
                  : null
            : null),
    decoration: InputDecoration(
      labelText: label,
      helperText: helperText,
      suffixIcon: suffix,
    ),
  );
}

class PhilippinePhoneInputFormatter extends TextInputFormatter {
  const PhilippinePhoneInputFormatter();

  static final _localMobilePattern = RegExp(r'^09\d*$');

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    if (!_localMobilePattern.hasMatch(newValue.text)) return newValue;

    final formatted = '+63${newValue.text.substring(1)}';
    int mapOffset(int offset) {
      if (offset < 0) return formatted.length;
      return (offset == 0 ? 0 : offset + 2).clamp(0, formatted.length);
    }

    return newValue.copyWith(
      text: formatted,
      selection: TextSelection(
        baseOffset: mapOffset(newValue.selection.baseOffset),
        extentOffset: mapOffset(newValue.selection.extentOffset),
        affinity: newValue.selection.affinity,
        isDirectional: newValue.selection.isDirectional,
      ),
      composing: TextRange.empty,
    );
  }
}

class VerifyEmailScreen extends StatefulWidget {
  const VerifyEmailScreen({super.key});

  @override
  State<VerifyEmailScreen> createState() => _VerifyEmailScreenState();
}

class _VerifyEmailScreenState extends State<VerifyEmailScreen> {
  Timer? _timer;
  int _remaining = 60;
  String? _verificationEmail;
  String _code = '';
  String? _error;
  String? _notice;
  bool _busy = false;
  bool _verified = false;

  @override
  void initState() {
    super.initState();
    _verificationEmail = context.read<AuthController>().pendingEmail;
    _startTimer(60);
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _startTimer(int seconds) {
    _timer?.cancel();
    setState(() => _remaining = seconds);
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (_remaining <= 1) {
        timer.cancel();
        setState(() => _remaining = 0);
      } else {
        setState(() => _remaining--);
      }
    });
  }

  Future<void> _verify() async {
    if (_code.length != 6) {
      setState(() => _error = 'Enter all 6 digits from the email.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _notice = null;
    });
    try {
      await context.read<AuthController>().verifyEmail(_code);
      if (mounted) setState(() => _verified = true);
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resend() async {
    setState(() {
      _busy = true;
      _error = null;
      _notice = null;
    });
    try {
      final seconds = await context.read<AuthController>().resendVerification();
      if (!mounted) return;
      setState(
        () => _notice = 'If the account is awaiting verification, a new code has been sent.',
      );
      _startTimer(seconds);
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final email = _verificationEmail ?? auth.pendingEmail;
    if (email == null) {
      return Scaffold(
        appBar: AppBar(),
        body: const EmptyView(
          title: 'No verification in progress',
          message: 'Return to sign in or registration to request a verification code.',
          icon: Icons.mark_email_unread_outlined,
        ),
      );
    }
    return Scaffold(
      appBar: AppBar(),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(22),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Card(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const BrandMark(),
                      const SizedBox(height: 28),
                      Text(
                        _verified
                            ? 'Email verified'
                            : 'Verify Your Email Address',
                        style: Theme.of(context).textTheme.headlineSmall
                            ?.copyWith(fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        _verified
                            ? auth.verificationPurpose == 'email_change'
                                  ? 'Your email address has been updated and verified.'
                                  : 'Email successfully verified! Your account is now active.'
                            : "We've sent a 6-digit verification code to $email. Please enter the code to complete your registration.",
                        style: const TextStyle(
                          color: Colors.black54,
                          height: 1.45,
                        ),
                      ),
                      const SizedBox(height: 22),
                      if (_error != null) InlineMessage(message: _error!),
                      if (_notice != null)
                        InlineMessage(message: _notice!, isError: false),
                      if (!_verified) ...[
                        OtpInput(onChanged: (value) => _code = value),
                        const SizedBox(height: 18),
                        FilledButton(
                          onPressed: _busy ? null : _verify,
                          child: _busy
                              ? const SizedBox(
                                  width: 21,
                                  height: 21,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: Colors.white,
                                  ),
                                )
                              : const Text('Verify Email'),
                        ),
                        const SizedBox(height: 8),
                        Center(
                          child: TextButton(
                            onPressed: _remaining > 0 || _busy ? null : _resend,
                            child: Text(
                              _remaining > 0
                                  ? 'Resend code in ${_remaining}s'
                                  : 'Resend Code',
                            ),
                          ),
                        ),
                      ] else
                        FilledButton(
                          onPressed: () => Navigator.of(context).pop(),
                          child: Text(
                            auth.verificationPurpose == 'email_change'
                                ? 'Done'
                                : 'Back to Sign In',
                          ),
                        ),
                      Center(
                        child: TextButton(
                          onPressed: () => Navigator.of(context).pop(),
                          child: const Text('Return to the previous page'),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
