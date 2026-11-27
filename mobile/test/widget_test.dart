import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pet_adoption_mobile/screens/auth_screens.dart';
import 'package:pet_adoption_mobile/widgets/otp_input.dart';

void main() {
  test('Philippine local mobile numbers receive the +63 prefix', () {
    const formatter = PhilippinePhoneInputFormatter();
    const oldValue = TextEditingValue(text: '');
    const localNumber = TextEditingValue(
      text: '09171234567',
      selection: TextSelection.collapsed(offset: 11),
    );
    const internationalNumber = TextEditingValue(
      text: '+14155551234',
      selection: TextSelection.collapsed(offset: 12),
    );

    expect(
      formatter.formatEditUpdate(oldValue, localNumber).text,
      '+639171234567',
    );
    expect(
      formatter.formatEditUpdate(oldValue, internationalNumber).text,
      '+14155551234',
    );
  });

  testWidgets('verification code input accepts a pasted six-digit code', (
    tester,
  ) async {
    String? value;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: OtpInput(onChanged: (code) => value = code)),
      ),
    );

    await tester.enterText(find.byType(TextField).first, '654321');
    await tester.pump();

    expect(value, '654321');
  });
}
