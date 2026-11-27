import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class ApiException implements Exception {
  const ApiException(this.message, {this.statusCode});

  final String message;
  final int? statusCode;

  @override
  String toString() => message;
}

class ApiClient {
  ApiClient({String? baseUrl, FlutterSecureStorage? storage})
    : baseUrl =
          baseUrl ??
          const String.fromEnvironment(
            'API_BASE_URL',
            defaultValue: 'http://10.0.2.2/PetAdoption/api.php',
          ),
      storage = storage ?? const FlutterSecureStorage() {
    _dio = Dio(BaseOptions(connectTimeout: const Duration(seconds: 15)));
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final session = await this.storage.read(key: _sessionKey);
          final csrf = await this.storage.read(key: _csrfKey);
          if (session != null) options.headers['Cookie'] = session;
          if (csrf != null &&
              !const {'GET', 'HEAD', 'OPTIONS'}.contains(options.method)) {
            options.headers['X-CSRF-Token'] = csrf;
          }
          handler.next(options);
        },
        onResponse: (response, handler) async {
          final cookies =
              response.headers.map['set-cookie'] ?? const <String>[];
          for (final header in cookies) {
            final pair = header.split(';').first.trim();
            if (pair.startsWith('PHPSESSID=')) {
              await this.storage.write(key: _sessionKey, value: pair);
            }
          }
          final body = response.data;
          if (body is Map && body['csrf_token'] is String) {
            await this.storage.write(
              key: _csrfKey,
              value: body['csrf_token'] as String,
            );
          }
          handler.next(response);
        },
      ),
    );
  }

  static const _sessionKey = 'php_session_cookie';
  static const _csrfKey = 'csrf_token';

  final String baseUrl;
  final FlutterSecureStorage storage;
  late final Dio _dio;

  Future<Map<String, dynamic>> get(
    String action, {
    Map<String, Object?> query = const {},
  }) => request(action, query: query);

  Future<Map<String, dynamic>> post(
    String action, {
    Object? data,
    Map<String, Object?> query = const {},
  }) => request(action, method: 'POST', data: data, query: query);

  Future<Map<String, dynamic>> request(
    String action, {
    String method = 'GET',
    Object? data,
    Map<String, Object?> query = const {},
  }) async {
    final parameters = <String, String>{
      'action': action,
      for (final entry in query.entries)
        if (entry.value != null) entry.key: entry.value.toString(),
    };
    final uri = Uri.parse(baseUrl).replace(queryParameters: parameters);
    try {
      final response = await _dio.requestUri(
        uri,
        data: data,
        options: Options(method: method),
      );
      final body = response.data;
      if (body is Map) return Map<String, dynamic>.from(body);
      throw const ApiException('The server returned an unexpected response.');
    } on DioException catch (error) {
      final body = error.response?.data;
      final message = body is Map && body['error'] is String
          ? body['error'] as String
          : error.response?.statusCode == 419
          ? 'Your session expired. Please sign in again.'
          : 'Unable to reach the server. Check your connection and try again.';
      throw ApiException(message, statusCode: error.response?.statusCode);
    }
  }

  Future<Uint8List> getBytes(
    String action, {
    Map<String, Object?> query = const {},
  }) async {
    final parameters = <String, String>{
      'action': action,
      for (final entry in query.entries)
        if (entry.value != null) entry.key: entry.value.toString(),
    };
    final uri = Uri.parse(baseUrl).replace(queryParameters: parameters);
    try {
      final response = await _dio.getUri<Uint8List>(
        uri,
        options: Options(responseType: ResponseType.bytes),
      );
      final bytes = response.data;
      if (bytes == null) {
        throw const ApiException('The server returned an empty file.');
      }
      return bytes;
    } on DioException catch (error) {
      final body = error.response?.data;
      final message = body is Map && body['error'] is String
          ? body['error'] as String
          : 'Unable to download this file. Please try again.';
      throw ApiException(message, statusCode: error.response?.statusCode);
    }
  }

  Future<void> clearSession() async {
    await storage.delete(key: _sessionKey);
    await storage.delete(key: _csrfKey);
  }
}
