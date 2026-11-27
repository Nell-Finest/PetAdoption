import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:pdf/widgets.dart' as pw;
import 'package:pet_adoption_mobile/core/pdf_service.dart';

void main() {
  test('adoption application PDF supports long submitted answers', () async {
    final response = {
      'application': {
        'application_code': 'APP-000001',
        'created_at': '2026-01-01 10:00:00',
        'status': 'Pending',
        'adopter_name': 'Alex Applicant',
        'reason_for_pet': 'Interested in providing a safe home. ' * 45,
        'reason': 'Ready to provide lifelong care. ' * 75,
        'terms_accepted': true,
      },
      'history': [
        {
          'to_status': 'Pending',
          'created_at': '2026-01-01 10:00:00',
          'public_note': 'Application received.',
        },
      ],
    };

    final bytes = await PdfService.adoptionApplication(response);

    expect(String.fromCharCodes(bytes.take(5)), '%PDF-');
    expect(bytes.length, greaterThan(1000));
  });

  test('rehoming PDF includes multiple submitted photos', () async {
    final image = img.Image(width: 1, height: 1);
    img.fill(image, color: img.ColorRgb8(255, 120, 80));
    final pixel = Uint8List.fromList(img.encodePng(image));
    final pet = {
      'id': 42,
      'name': 'Milo',
      'review_status': 'Pending',
      'description': 'A friendly pet. ' * 150,
      'rehoming_reason': 'The family is relocating. ' * 80,
      'history': [
        {'to_status': 'Pending', 'public_note': 'Pet submission received.'},
      ],
    };

    final bytes = await PdfService.rehomingSubmission(
      pet,
      photos: [pw.MemoryImage(pixel), pw.MemoryImage(pixel)],
    );

    expect(String.fromCharCodes(bytes.take(5)), '%PDF-');
    expect(bytes.length, greaterThan(1000));
  });
}
