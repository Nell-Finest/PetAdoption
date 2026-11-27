import 'dart:typed_data';

import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

class PdfService {
  static const _green = PdfColor.fromInt(0xFF3F694C);
  static const _ink = PdfColor.fromInt(0xFF27372D);

  static Future<Uint8List> adoptionApplication(
    Map<String, dynamic> response,
  ) async {
    final application = _map(response['application']);
    final rows = <List<String>>[
      ['Reference', _value(application['application_code'])],
      ['Submitted', _value(application['created_at'])],
      ['Status', _value(application['status'])],
      ['Applicant', _value(application['adopter_name'])],
      ['Email', _value(application['adopter_email'])],
      ['Contact', _value(application['adopter_phone'])],
      ['Address', _value(application['adopter_address'])],
      [
        'Age / gender',
        '${_value(application['applicant_age'])} / ${_value(application['applicant_gender'])}',
      ],
      ['Occupation', _value(application['occupation'])],
      ['Pet', _value(application['pet_name'])],
      [
        'Type / breed',
        '${_value(application['pet_type'])} / ${_value(application['pet_breed'])}',
      ],
      ['Pet listing ID', _value(application['pet_listing_id'])],
      ['Pet owner', _value(application['pet_owner_name'])],
      ['Owner contact', _value(application['pet_owner_email'])],
      [
        'Residence',
        '${_value(application['housing_type'])} / ${_value(application['home_ownership'])}',
      ],
      ['Household members', _value(application['household_members'])],
      ['Fenced yard', _value(application['fenced_yard'])],
      ['Household agrees', _value(application['household_agrees'])],
      ['Other pets', _value(application['has_other_pets'])],
      ['Other pet details', _value(application['other_pets_details'])],
      ['Hours pet is alone', _value(application['hours_alone'])],
      ['Caregiver', _value(application['caregiver_name'])],
      ['Previous pet ownership', _value(application['owned_pet_before'])],
      ['Currently has pets', _value(application['currently_has_pets'])],
      ['Daily care commitment', _value(application['can_provide_care'])],
      [
        'Veterinary care commitment',
        _value(application['willing_medical_care']),
      ],
      ['Lifetime commitment', _value(application['lifetime_commitment'])],
      [
        'Post-adoption monitoring',
        _value(application['post_adoption_monitoring']),
      ],
      ['Reason for choosing this pet', _value(application['reason_for_pet'])],
      ['Adoption commitment', _value(application['reason'])],
      ['Applicant agreement', _value(application['terms_accepted'])],
      ['Staff remarks', _value(application['staff_remarks'])],
    ];
    final history = _list(response['history']);
    final interviews = _list(response['interviews']);
    final documents = _list(response['documents']);
    return _build(
      title: 'PET ADOPTION APPLICATION',
      reference: _value(application['application_code']),
      sections: [
        _section('APPLICATION DETAILS', rows.take(3).toList()),
        _section('APPLICANT INFORMATION', rows.skip(3).take(6).toList()),
        _section('PET AND OWNER INFORMATION', rows.skip(9).take(5).toList()),
        _section('HOME AND HOUSEHOLD', rows.skip(14).take(7).toList()),
        _section('PET CARE AND RESPONSIBILITY', rows.skip(21).toList()),
        if (history.isNotEmpty)
          _section(
            'ADMINISTRATIVE HISTORY',
            history
                .map(
                  (item) => [
                    '${_value(item['to_status'])} / ${_value(item['created_at'])}',
                    _value(item['public_note']),
                  ],
                )
                .toList(),
          ),
        if (interviews.isNotEmpty)
          _section(
            'INTERVIEWS',
            interviews
                .map(
                  (item) => [
                    '${_value(item['interview_status'])} / ${_value(item['scheduled_at'])}',
                    _value(item['assessment']),
                  ],
                )
                .toList(),
          ),
        if (documents.isNotEmpty)
          _section(
            'SUBMITTED DOCUMENTS',
            documents
                .map(
                  (item) => [
                    _value(item['document_type']),
                    '${_value(item['original_name'])} / ${_value(item['mime_type'])}',
                  ],
                )
                .toList(),
          ),
      ],
    );
  }

  static Future<Uint8List> rehomingSubmission(
    Map<String, dynamic> pet, {
    List<pw.ImageProvider> photos = const [],
  }) async {
    final history = _list(pet['history']);
    final rows = [
      ['Reference', 'REH-${_value(pet['id']).padLeft(6, '0')}'],
      ['Submitted', _value(pet['created_at'])],
      ['Review status', _value(pet['review_status'])],
      ['Owner', _value(pet['owner_name'])],
      ['Email', _value(pet['owner_email'])],
      ['Contact', _value(pet['owner_phone'])],
      ['Address', _value(pet['owner_address'])],
      ['Owner ID', _value(pet['submission_owner_id'])],
      ['Pet name', _value(pet['name'])],
      ['Pet type / breed', '${_value(pet['type'])} / ${_value(pet['breed'])}'],
      ['Age', _value(pet['age_months'])],
      ['Gender / size', '${_value(pet['gender'])} / ${_value(pet['size'])}'],
      ['Color', _value(pet['color'])],
      ['Health condition', _value(pet['health_info'])],
      ['Vaccination status', _value(pet['vaccination_status'])],
      ['Neutered / spayed', _value(pet['neutered_status'])],
      ['Reason for rehoming', _value(pet['rehoming_reason'])],
      ['Pet description', _value(pet['description'])],
      ['Administrative review note', _value(pet['review_note'])],
    ];
    return _build(
      title: 'PET REHOMING SUBMISSION',
      reference: 'REH-${_value(pet['id']).padLeft(6, '0')}',
      sections: [
        _section('SUBMISSION DETAILS', rows.take(3).toList()),
        _section('PET OWNER INFORMATION', rows.skip(3).take(5).toList()),
        _section('PET INFORMATION', rows.skip(8).take(8).toList()),
        _section('REHOMING INFORMATION', rows.skip(16).toList()),
        if (photos.isNotEmpty)
          [
            _sectionTitle('PET PHOTOS'),
            pw.Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                for (final image in photos)
                  pw.Container(
                    width: 235,
                    height: 150,
                    decoration: pw.BoxDecoration(
                      border: pw.Border.all(color: PdfColors.grey300),
                    ),
                    child: pw.Image(image, fit: pw.BoxFit.contain),
                  ),
              ],
            ),
            pw.SizedBox(height: 15),
          ],
        if (history.isNotEmpty)
          _section(
            'ADMINISTRATIVE REVIEW HISTORY',
            history
                .map(
                  (item) => [
                    '${_value(item['to_status'])} / ${_value(item['created_at'])}',
                    [
                      _value(item['changed_by']),
                      _value(item['public_note']),
                    ].where((part) => part != 'Not provided').join(' - '),
                  ],
                )
                .toList(),
          ),
      ],
    );
  }

  static Future<Uint8List> _build({
    required String title,
    required String reference,
    required List<List<pw.Widget>> sections,
  }) async {
    final generated = DateTime.now().toIso8601String();
    final document = pw.Document();
    document.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.fromLTRB(42, 42, 42, 52),
        header: (context) => pw.Container(
          margin: const pw.EdgeInsets.only(bottom: 18),
          padding: const pw.EdgeInsets.only(bottom: 10),
          decoration: const pw.BoxDecoration(
            border: pw.Border(bottom: pw.BorderSide(color: _green, width: 1.4)),
          ),
          child: pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Row(
                children: [
                  pw.Container(
                    width: 27,
                    height: 27,
                    decoration: pw.BoxDecoration(
                      color: _green,
                      borderRadius: pw.BorderRadius.circular(8),
                    ),
                    child: pw.Center(
                      child: pw.Text(
                        'HT',
                        style: pw.TextStyle(
                          color: PdfColors.white,
                          fontSize: 9,
                          fontWeight: pw.FontWeight.bold,
                        ),
                      ),
                    ),
                  ),
                  pw.SizedBox(width: 8),
                  pw.Text(
                    'Happy Tails',
                    style: pw.TextStyle(
                      fontSize: 16,
                      fontWeight: pw.FontWeight.bold,
                      color: _ink,
                    ),
                  ),
                ],
              ),
              pw.Text(
                'Pet Adoption System',
                style: const pw.TextStyle(
                  fontSize: 9,
                  color: PdfColors.grey700,
                ),
              ),
            ],
          ),
        ),
        footer: (context) => pw.Container(
          margin: const pw.EdgeInsets.only(top: 15),
          padding: const pw.EdgeInsets.only(top: 8),
          decoration: const pw.BoxDecoration(
            border: pw.Border(top: pw.BorderSide(color: PdfColors.grey300)),
          ),
          child: pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text(
                'Generated $generated / Ref $reference',
                style: const pw.TextStyle(
                  fontSize: 8,
                  color: PdfColors.grey700,
                ),
              ),
              pw.Text(
                'Page ${context.pageNumber} of ${context.pagesCount}',
                style: const pw.TextStyle(
                  fontSize: 8,
                  color: PdfColors.grey700,
                ),
              ),
            ],
          ),
        ),
        build: (context) => [
          pw.Center(
            child: pw.Padding(
              padding: const pw.EdgeInsets.only(bottom: 5),
              child: pw.Text(
                title,
                style: pw.TextStyle(
                  fontSize: 17,
                  fontWeight: pw.FontWeight.bold,
                  color: _ink,
                ),
              ),
            ),
          ),
          pw.Center(
            child: pw.Text(
              'Reference $reference',
              style: const pw.TextStyle(fontSize: 9, color: PdfColors.grey700),
            ),
          ),
          pw.SizedBox(height: 18),
          ...sections.expand((section) => section),
        ],
      ),
    );
    return document.save();
  }

  static List<pw.Widget> _section(String title, List<List<String>> rows) => [
    _sectionTitle(title),
    pw.Table(
      border: pw.TableBorder.all(color: PdfColors.grey300, width: 0.5),
      columnWidths: const {
        0: pw.FlexColumnWidth(1.05),
        1: pw.FlexColumnWidth(2),
      },
      children: [
        for (final row in _splitRows(rows))
          pw.TableRow(
            children: [
              _cell(row.first, isLabel: true),
              _cell(row.length > 1 ? row[1] : ''),
            ],
          ),
      ],
    ),
    pw.SizedBox(height: 14),
  ];

  static List<List<String>> _splitRows(List<List<String>> rows) {
    final result = <List<String>>[];
    for (final row in rows) {
      final label = row.isEmpty ? '' : row.first;
      final value = row.length > 1 ? row[1] : '';
      var start = 0;
      while (value.length - start > 260) {
        var end = value.lastIndexOf(' ', start + 260);
        if (end <= start) {
          end = start + 260;
        } else {
          end++;
        }
        result.add([start == 0 ? label : '', value.substring(start, end)]);
        start = end;
      }
      result.add([start == 0 ? label : '', value.substring(start)]);
    }
    return result;
  }

  static pw.Widget _sectionTitle(String title) => pw.Padding(
    padding: const pw.EdgeInsets.only(bottom: 6),
    child: pw.Text(
      title,
      style: pw.TextStyle(
        fontSize: 10,
        fontWeight: pw.FontWeight.bold,
        color: _green,
      ),
    ),
  );

  static pw.Widget _cell(String text, {bool isLabel = false}) => pw.Padding(
    padding: const pw.EdgeInsets.symmetric(horizontal: 7, vertical: 6),
    child: pw.Text(
      text,
      style: pw.TextStyle(
        fontSize: 8.5,
        color: isLabel ? _ink : PdfColors.grey800,
        fontWeight: isLabel ? pw.FontWeight.bold : pw.FontWeight.normal,
      ),
    ),
  );

  static Map<String, dynamic> _map(Object? value) =>
      value is Map ? Map<String, dynamic>.from(value) : {};

  static List<Map<String, dynamic>> _list(Object? value) => value is List
      ? value
            .whereType<Map>()
            .map((item) => Map<String, dynamic>.from(item))
            .toList()
      : [];

  static String _value(Object? value) {
    if (value == null || value.toString().trim().isEmpty) return 'Not provided';
    if (value is bool) return value ? 'Yes' : 'No';
    if (value.toString() == 't') return 'Yes';
    if (value.toString() == 'f') return 'No';
    return value.toString();
  }
}
