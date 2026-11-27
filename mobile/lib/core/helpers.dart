import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import 'auth_controller.dart';

String petImageUrl(BuildContext context, String? path) {
  if (path == null || path.isEmpty) return '';
  final api = context.read<AuthController>().api;
  return Uri.parse(api.baseUrl).resolve(path).toString();
}

String readableDate(Object? value) {
  if (value == null || value.toString().isEmpty) return '—';
  final parsed = DateTime.tryParse(value.toString());
  if (parsed == null) return value.toString();
  return '${parsed.year}-${parsed.month.toString().padLeft(2, '0')}-${parsed.day.toString().padLeft(2, '0')}';
}

String petAge(Object? value) {
  final months = int.tryParse(value?.toString() ?? '');
  if (months == null) return 'Age not listed';
  if (months < 12) return '$months ${months == 1 ? 'month' : 'months'}';
  final years = months ~/ 12;
  final remainder = months % 12;
  return remainder == 0
      ? '$years ${years == 1 ? 'year' : 'years'}'
      : '$years y $remainder mo';
}

String displayValue(Object? value) {
  if (value == null || value.toString().trim().isEmpty) return 'Not provided';
  if (value is bool) return value ? 'Yes' : 'No';
  if (value.toString() == 't') return 'Yes';
  if (value.toString() == 'f') return 'No';
  return value.toString();
}
