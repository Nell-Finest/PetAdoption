import 'package:flutter/foundation.dart';

import 'api_client.dart';

class AuthController extends ChangeNotifier {
  AuthController(this.api);

  final ApiClient api;
  Map<String, dynamic>? user;
  bool loading = true;
  String? initializationError;
  String? pendingEmail;
  String verificationPurpose = 'registration';

  bool get isAuthenticated => user != null;

  Future<void> initialize() async {
    try {
      final result = await api.get('me');
      user = _asMap(result['user']);
    } on ApiException catch (error) {
      initializationError = error.message;
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> login(String email, String password) async {
    final result = await api.post(
      'login',
      data: {'email': email.trim(), 'password': password},
    );
    user = _asMap(result['user']);
    initializationError = null;
    notifyListeners();
  }

  Future<int> register(Map<String, String> values) async {
    final result = await api.post('register', data: values);
    pendingEmail = values['email']?.trim();
    verificationPurpose = 'registration';
    notifyListeners();
    return result['resend_after_seconds'] is int
        ? result['resend_after_seconds'] as int
        : 60;
  }

  void beginVerification(String email) {
    pendingEmail = email.trim();
    verificationPurpose = 'registration';
    notifyListeners();
  }

  Future<int> requestEmailChange(String email) async {
    final result = await api.post(
      'email-change-request',
      data: {'email': email.trim()},
    );
    pendingEmail = email.trim();
    verificationPurpose = 'email_change';
    notifyListeners();
    return result['resend_after_seconds'] is int
        ? result['resend_after_seconds'] as int
        : 60;
  }

  Future<void> verifyEmail(String code) async {
    final email = pendingEmail;
    if (email == null) {
      throw const ApiException(
        'Return to registration and request a new code.',
      );
    }
    final result = await api.post(
      'email-verification',
      data: {'email': email, 'code': code, 'purpose': verificationPurpose},
    );
    if (verificationPurpose == 'email_change') {
      user = _asMap(result['user']);
    }
    pendingEmail = null;
    notifyListeners();
  }

  Future<int> resendVerification() async {
    final email = pendingEmail;
    if (email == null) {
      throw const ApiException(
        'Return to registration and request a new code.',
      );
    }
    final result = await api.post(
      'email-verification-resend',
      data: {'email': email, 'purpose': verificationPurpose},
    );
    return result['resend_after_seconds'] is int
        ? result['resend_after_seconds'] as int
        : 60;
  }

  Future<void> logout() async {
    try {
      await api.post('logout');
    } finally {
      await api.clearSession();
      user = null;
      pendingEmail = null;
      notifyListeners();
    }
  }

  void updateUser(Map<String, dynamic> updatedUser) {
    user = updatedUser;
    notifyListeners();
  }

  static Map<String, dynamic>? _asMap(Object? value) =>
      value is Map ? Map<String, dynamic>.from(value) : null;
}
