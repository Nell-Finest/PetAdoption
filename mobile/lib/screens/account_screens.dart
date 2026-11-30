import 'dart:io';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/auth_controller.dart';
import '../core/helpers.dart';
import '../widgets/app_widgets.dart';
import 'auth_screens.dart';

class MyApplicationsScreen extends StatefulWidget {
  const MyApplicationsScreen({super.key});

  @override
  State<MyApplicationsScreen> createState() => _MyApplicationsScreenState();
}

class _MyApplicationsScreenState extends State<MyApplicationsScreen> {
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final response = await context.read<AuthController>().api.get(
        'applications',
      );
      final raw = response['applications'];
      if (mounted) {
        setState(() {
          _items = raw is List
              ? raw
                    .whereType<Map>()
                    .map((row) => Map<String, dynamic>.from(row))
                    .toList()
              : [];
        });
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: _load,
    child: ListView(
      padding: const EdgeInsets.all(18),
      children: [
        Text(
          'Applications',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 5),
        const Text('Track your adoption applications and pet inquiries.'),
        const SizedBox(height: 16),
        if (_error != null) InlineMessage(message: _error!),
        if (_loading)
          const SizedBox(
            height: 240,
            child: LoadingView(label: 'Loading applications...'),
          )
        else if (_items.isEmpty)
          const SizedBox(
            height: 280,
            child: EmptyView(
              title: 'No applications yet',
              message:
                  'Your adoption applications and inquiries will appear here.',
              icon: Icons.assignment_outlined,
            ),
          )
        else
          for (final item in _items)
            _ApplicationCard(item: item, onChanged: _load),
      ],
    ),
  );
}

class _ApplicationCard extends StatelessWidget {
  const _ApplicationCard({required this.item, required this.onChanged});

  final Map<String, dynamic> item;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context) {
    final isInquiry = item['is_owner_inquiry'] == true;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(15),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    item['pet_name']?.toString() ?? 'Pet application',
                    style: Theme.of(context).textTheme.titleMedium
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                ),
                _StatusPill(item['status']?.toString() ?? 'Pending'),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              '${item['application_code'] ?? 'Application'} · ${isInquiry ? 'Pet owner inquiry' : 'Submitted ${readableDate(item['created_at'])}'}',
              style: const TextStyle(color: Colors.black54, fontSize: 13),
            ),
            if (item['staff_remarks'] != null &&
                item['staff_remarks'].toString().isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(
                'Update: ${item['staff_remarks']}',
                style: const TextStyle(color: Colors.black87, height: 1.35),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _StatusPill extends StatelessWidget {
  const _StatusPill(this.status);

  final String status;

  @override
  Widget build(BuildContext context) {
    final color = switch (status.toLowerCase()) {
      'approved' || 'completed' || 'available' => const Color(0xFF2E6E43),
      'rejected' => const Color(0xFF9B4031),
      _ => const Color(0xFF8A6423),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(
        status,
        style: TextStyle(
          color: color,
          fontSize: 12,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class RehomingScreen extends StatefulWidget {
  const RehomingScreen({super.key});

  @override
  State<RehomingScreen> createState() => _RehomingScreenState();
}

class _RehomingScreenState extends State<RehomingScreen> {
  List<Map<String, dynamic>> _pets = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final response = await context.read<AuthController>().api.get(
        'owner-pets',
      );
      final rows = response['pets'];
      if (mounted) {
        setState(() {
          _pets = rows is List
              ? rows
                    .whereType<Map>()
                    .map((row) => Map<String, dynamic>.from(row))
                    .toList()
              : [];
        });
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openForm({
    Map<String, dynamic>? pet,
    bool answerRequest = false,
  }) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) =>
            RehomingFormScreen(pet: pet, answerRequest: answerRequest),
      ),
    );
    if (mounted) _load();
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: _load,
    child: ListView(
      padding: const EdgeInsets.all(18),
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'My pets',
                style: Theme.of(context).textTheme.headlineSmall
                    ?.copyWith(fontWeight: FontWeight.w800),
              ),
            ),
            FilledButton.icon(
              onPressed: () => _openForm(),
              icon: const Icon(Icons.add),
              label: const Text('Submit pet'),
            ),
          ],
        ),
        const SizedBox(height: 6),
        const Text(
          'See review status, adoption availability, and owner requests.',
        ),
        const SizedBox(height: 15),
        if (_error != null) InlineMessage(message: _error!),
        if (_loading)
          const SizedBox(
            height: 250,
            child: LoadingView(label: 'Loading your pets...'),
          )
        else if (_pets.isEmpty)
          const SizedBox(
            height: 280,
            child: EmptyView(
              title: 'No submitted pets',
              message:
                  'Submit a pet when you need help finding them a new home.',
              icon: Icons.volunteer_activism_outlined,
            ),
          )
        else
          for (final pet in _pets)
            _OwnerPetCard(
              pet: pet,
              onRefresh: _load,
              onEdit: () => _openForm(pet: pet),
              onAnswer: () => _openForm(pet: pet, answerRequest: true),
            ),
      ],
    ),
  );
}

class _OwnerPetCard extends StatelessWidget {
  const _OwnerPetCard({
    required this.pet,
    required this.onRefresh,
    required this.onEdit,
    required this.onAnswer,
  });

  final Map<String, dynamic> pet;
  final VoidCallback onRefresh;
  final VoidCallback onEdit;
  final VoidCallback onAnswer;

  @override
  Widget build(BuildContext context) {
    final status = pet['review_status']?.toString() ?? 'Pending';
    final needsInformation = status == 'Needs More Information';
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(15),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    pet['name']?.toString() ?? 'Pet',
                    style: Theme.of(context).textTheme.titleMedium
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                ),
                _StatusPill(status),
              ],
            ),
            const SizedBox(height: 5),
            Text(
              '${pet['type'] ?? 'Pet'} · ${pet['status'] ?? 'Pending Adoption'} · Submitted ${readableDate(pet['created_at'])}',
              style: const TextStyle(color: Colors.black54, fontSize: 13),
            ),
            if (pet['review_note'] != null &&
                pet['review_note'].toString().isNotEmpty) ...[
              const SizedBox(height: 10),
              InlineMessage(
                message: pet['review_note'].toString(),
                isError: needsInformation || status == 'Rejected',
              ),
            ],
            if (needsInformation)
              FilledButton.icon(
                onPressed: onAnswer,
                icon: const Icon(Icons.reply),
                label: const Text('Add Requested Information'),
              )
            else if (pet['status'] != 'Adopted' &&
                status != 'Resubmitted for Review')
              Align(
                alignment: Alignment.centerRight,
                child: TextButton.icon(
                  onPressed: onEdit,
                  icon: const Icon(Icons.edit_outlined),
                  label: const Text('Edit details'),
                ),
              ),
            if (pet['history'] is List &&
                (pet['history'] as List).isNotEmpty) ...[
              const Divider(),
              for (final history in pet['history'] as List)
                if (history is Map)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Text(
                      '${history['to_status'] ?? 'Updated'} · ${readableDate(history['created_at'])}${(history['public_note']?.toString() ?? '').isNotEmpty ? ' — ${history['public_note']}' : ''}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: Colors.black54,
                      ),
                    ),
                  ),
            ],
          ],
        ),
      ),
    );
  }
}

class RehomingFormScreen extends StatefulWidget {
  const RehomingFormScreen({super.key, this.pet, this.answerRequest = false});

  final Map<String, dynamic>? pet;
  final bool answerRequest;

  @override
  State<RehomingFormScreen> createState() => _RehomingFormScreenState();
}

class _RehomingFormScreenState extends State<RehomingFormScreen> {
  final _formKey = GlobalKey<FormState>();
  final _picker = ImagePicker();
  final Map<String, TextEditingController> _fields = {};
  final List<XFile> _photos = [];
  final List<PlatformFile> _documents = [];
  bool _busy = false;
  String? _error;
  String _type = 'Dog';
  String _gender = 'Female';
  String _size = 'Medium';
  String _vaccination = 'Unknown';
  String _neutered = 'Unknown';

  TextEditingController _controller(String key, [String initial = '']) =>
      _fields.putIfAbsent(key, () => TextEditingController(text: initial));

  @override
  void initState() {
    super.initState();
    final pet = widget.pet ?? const {};
    for (final key in [
      'name',
      'breed',
      'age_months',
      'color',
      'health_info',
      'description',
      'rehoming_reason',
    ]) {
      _controller(key, pet[key]?.toString() ?? '');
    }
    _type = pet['type']?.toString() ?? 'Dog';
    _gender = pet['gender']?.toString() ?? 'Female';
    _size = pet['size']?.toString() ?? 'Medium';
    _vaccination = pet['vaccination_status']?.toString() ?? 'Unknown';
    _neutered = pet['neutered_status']?.toString() ?? 'Unknown';
  }

  @override
  void dispose() {
    for (final controller in _fields.values) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> _pickPhotos() async {
    try {
      final images = await _picker.pickMultiImage(imageQuality: 85);
      if (images.isEmpty) return;
      if (_photos.length + images.length > 6) {
        setState(() => _error = 'Choose no more than 6 photos.');
        return;
      }
      setState(() {
        _photos.addAll(images);
        _error = null;
      });
    } on Exception catch (_) {
      setState(() => _error = 'Could not open your photos.');
    }
  }

  Future<void> _pickDocuments() async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: const ['jpg', 'jpeg', 'png', 'webp', 'pdf'],
      allowMultiple: true,
      withData: true,
    );
    if (result == null) return;
    if (result.files.length + _documents.length > 4) {
      setState(() => _error = 'Choose no more than 4 supporting documents.');
      return;
    }
    setState(() {
      _documents.addAll(result.files);
      _error = null;
    });
  }

  Future<MultipartFile> _photoFile(XFile file) async =>
      MultipartFile.fromFile(file.path, filename: file.name);

  Future<MultipartFile> _docFile(PlatformFile file) async {
    if (file.bytes != null) {
      return MultipartFile.fromBytes(file.bytes!, filename: file.name);
    }
    if (file.path != null) {
      return MultipartFile.fromFile(file.path!, filename: file.name);
    }
    throw const ApiException('The selected document could not be read.');
  }

  Future<void> _submit() async {
    setState(() => _error = null);
    if (!_formKey.currentState!.validate()) return;
    if (widget.pet == null && _photos.isEmpty) {
      setState(() => _error = 'Upload at least one clear pet photo.');
      return;
    }
    if (widget.answerRequest &&
        _controller('response_message').text.trim().isEmpty) {
      setState(
        () => _error = 'Reply to the administrator request before submitting.',
      );
      return;
    }
    setState(() => _busy = true);
    final api = context.read<AuthController>().api;
    try {
      final payload = <String, dynamic>{
        for (final entry in _fields.entries) entry.key: entry.value.text.trim(),
        'type': _type,
        'gender': _gender,
        'size': _size,
        'vaccination_status': _vaccination,
        'neutered_status': _neutered,
        if (_photos.isNotEmpty)
          'photos': await Future.wait(_photos.map(_photoFile)),
        if (_documents.isNotEmpty)
          'supporting_documents': await Future.wait(_documents.map(_docFile)),
      };
      if (widget.answerRequest) {
        await api.post(
          'owner-pet-response',
          query: {'id': widget.pet!['id']},
          data: FormData.fromMap(payload),
        );
      } else if (widget.pet != null) {
        await api.post(
          'owner-pet',
          query: {'id': widget.pet!['id']},
          data: FormData.fromMap(payload),
        );
      } else {
        await api.post('owner-pets', data: FormData.fromMap(payload));
      }
      if (mounted) {
        Navigator.of(context).pop();
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (error) {
      if (mounted) {
        setState(
          () => _error = 'Could not submit the pet details. Please try again.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final editing = widget.pet != null;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          widget.answerRequest
              ? 'Respond to request'
              : editing
              ? 'Edit pet submission'
              : 'Submit a pet',
        ),
      ),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(18, 8, 18, 30),
          children: [
            Text(
              widget.answerRequest
                  ? 'Provide the requested information'
                  : editing
                  ? 'Update your pet information'
                  : 'Find a loving new home',
              style: Theme.of(context).textTheme.headlineSmall
                  ?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 14),
            if (_error != null) InlineMessage(message: _error!),
            if (widget.answerRequest)
              TextFormField(
                controller: _controller('response_message'),
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'Your response to the administrator',
                ),
                validator: (value) => value == null || value.trim().isEmpty
                    ? 'Enter a response.'
                    : null,
              ),
            _section('Pet details', [
              _text('name', 'Pet name'),
              _dropdown('Pet type', _type, const [
                'Dog',
                'Cat',
                'Bird',
                'Rabbit',
                'Other',
              ], (value) => setState(() => _type = value)),
              _text('breed', 'Breed (optional)', optional: true),
              _text(
                'age_months',
                'Age in months',
                keyboardType: TextInputType.number,
              ),
              _dropdown('Gender', _gender, const [
                'Male',
                'Female',
              ], (value) => setState(() => _gender = value)),
              _dropdown('Size', _size, const [
                'Small',
                'Medium',
                'Large',
              ], (value) => setState(() => _size = value)),
              _text('color', 'Color'),
              _text('health_info', 'Health condition', maxLines: 3),
              _dropdown('Vaccination status', _vaccination, const [
                'Yes',
                'No',
                'Unknown',
              ], (value) => setState(() => _vaccination = value)),
              _dropdown('Neutered/spayed status', _neutered, const [
                'Yes',
                'No',
                'Unknown',
              ], (value) => setState(() => _neutered = value)),
              _text('description', 'Pet description', maxLines: 4),
              _text('rehoming_reason', 'Reason for rehoming', maxLines: 4),
            ]),
            _section('Photos', [
              OutlinedButton.icon(
                onPressed: _pickPhotos,
                icon: const Icon(Icons.add_photo_alternate_outlined),
                label: Text(
                  _photos.isEmpty
                      ? 'Add up to 6 pet photos'
                      : 'Add more photos (${_photos.length}/6)',
                ),
              ),
              if (!editing && _photos.isEmpty)
                const Text(
                  'At least one photo is required.',
                  style: TextStyle(color: Colors.black54, fontSize: 12),
                ),
              if (_photos.isNotEmpty)
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final photo in _photos)
                      Stack(
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(10),
                            child: Image.file(
                              File(photo.path),
                              width: 78,
                              height: 78,
                              fit: BoxFit.cover,
                            ),
                          ),
                          Positioned(
                            right: 0,
                            child: IconButton(
                              onPressed: () =>
                                  setState(() => _photos.remove(photo)),
                              icon: const Icon(Icons.cancel, color: Colors.red),
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
              if (widget.answerRequest)
                OutlinedButton.icon(
                  onPressed: _pickDocuments,
                  icon: const Icon(Icons.attach_file),
                  label: Text(
                    _documents.isEmpty
                        ? 'Add supporting documents (optional)'
                        : '${_documents.length} document(s) selected',
                  ),
                ),
            ]),
            FilledButton(
              onPressed: _busy ? null : _submit,
              child: _busy
                  ? const SizedBox(
                      height: 20,
                      width: 20,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    )
                  : Text(
                      widget.answerRequest
                          ? 'Submit information'
                          : editing
                          ? 'Save and resubmit for review'
                          : 'Submit for admin review',
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _section(String title, List<Widget> children) => Card(
    margin: const EdgeInsets.only(bottom: 13),
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: Theme.of(context).textTheme.titleMedium
                ?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 13),
          ...children.expand((child) => [child, const SizedBox(height: 11)]),
        ],
      ),
    ),
  );

  Widget _text(
    String key,
    String label, {
    TextInputType? keyboardType,
    int maxLines = 1,
    bool optional = false,
  }) => TextFormField(
    controller: _controller(key),
    keyboardType: keyboardType,
    maxLines: maxLines,
    validator: (value) {
      final text = value?.trim() ?? '';
      if (!optional && text.isEmpty) return 'This field is required.';
      if (key == 'age_months') {
        final age = int.tryParse(text);
        if (age == null || age < 0 || age > 240) {
          return 'Enter an age from 0 to 240 months.';
        }
      }
      return null;
    },
    decoration: InputDecoration(labelText: label),
  );

  Widget _dropdown(
    String label,
    String current,
    List<String> options,
    ValueChanged<String> onChanged,
  ) => DropdownButtonFormField<String>(
    initialValue: current,
    decoration: InputDecoration(labelText: label),
    items: [
      for (final option in options)
        DropdownMenuItem(value: option, child: Text(option)),
    ],
    onChanged: (value) {
      if (value != null) onChanged(value);
    },
  );
}

class NotificationScreen extends StatefulWidget {
  const NotificationScreen({super.key});

  @override
  State<NotificationScreen> createState() => _NotificationScreenState();
}

class _NotificationScreenState extends State<NotificationScreen> {
  List<Map<String, dynamic>> _notifications = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final response = await context.read<AuthController>().api.get(
        'notifications',
      );
      final items = response['notifications'];
      if (mounted) {
        setState(() {
          _notifications = items is List
              ? items
                    .whereType<Map>()
                    .map((row) => Map<String, dynamic>.from(row))
                    .toList()
              : [];
        });
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _markRead(Object? id) async {
    try {
      await context.read<AuthController>().api.post(
        'notifications',
        query: {'id': id},
      );
      _load();
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    }
  }

  Future<void> _markAllRead() async {
    try {
      await context.read<AuthController>().api.post(
        'notifications',
        query: {'all': 1},
      );
      _load();
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    }
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: _load,
    child: ListView(
      padding: const EdgeInsets.all(18),
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'Notifications',
                style: Theme.of(context).textTheme.headlineSmall
                    ?.copyWith(fontWeight: FontWeight.w800),
              ),
            ),
            if (_notifications.any((item) => item['read_at'] == null))
              TextButton(
                onPressed: _markAllRead,
                child: const Text('Mark all read'),
              ),
          ],
        ),
        const SizedBox(height: 14),
        if (_error != null) InlineMessage(message: _error!),
        if (_loading)
          const SizedBox(height: 250, child: LoadingView())
        else if (_notifications.isEmpty)
          const SizedBox(
            height: 280,
            child: EmptyView(
              title: 'You are all caught up',
              message: 'Updates about applications and pet submissions will appear here.',
              icon: Icons.notifications_none,
            ),
          )
        else
          for (final item in _notifications)
            Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: ListTile(
                onTap: item['read_at'] == null
                    ? () => _markRead(item['id'])
                    : null,
                leading: CircleAvatar(
                  backgroundColor: item['read_at'] == null
                      ? const Color(0xFFE5F0E7)
                      : const Color(0xFFF0F1ED),
                  child: Icon(
                    item['read_at'] == null
                        ? Icons.mark_email_unread_outlined
                        : Icons.notifications_none,
                    color: const Color(0xFF3F694C),
                  ),
                ),
                title: Text(item['title']?.toString() ?? 'Update'),
                subtitle: Text(
                  '${item['message'] ?? ''}\n${readableDate(item['created_at'])}',
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                ),
                isThreeLine: true,
              ),
            ),
      ],
    ),
  );
}

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _address = TextEditingController();
  final _newEmail = TextEditingController();
  final _currentPassword = TextEditingController();
  final _newPassword = TextEditingController();
  bool _currentPasswordObscure = true;
  bool _newPasswordObscure = true;
  bool _saving = false;
  String? _error;
  String? _notice;
  bool _initialized = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_initialized) return;
    final user = context.read<AuthController>().user ?? const {};
    _name.text = user['full_name']?.toString() ?? '';
    _email.text = user['email']?.toString() ?? '';
    _phone.text = user['phone']?.toString() ?? '';
    _address.text = user['address']?.toString() ?? '';
    _initialized = true;
  }

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _phone.dispose();
    _address.dispose();
    _newEmail.dispose();
    _currentPassword.dispose();
    _newPassword.dispose();
    super.dispose();
  }

  Future<void> _saveProfile() async {
    final auth = context.read<AuthController>();
    setState(() {
      _saving = true;
      _error = null;
      _notice = null;
    });
    try {
      final response = await auth.api.post(
        'profile',
        data: {
          'full_name': _name.text.trim(),
          'email': _email.text.trim(),
          'phone': _phone.text.trim(),
          'address': _address.text.trim(),
        },
      );
      final savedUser = response['user'] is Map
          ? Map<String, dynamic>.from(response['user'] as Map)
          : <String, dynamic>{};
      auth.updateUser({
        ...?auth.user,
        ...savedUser,
        'full_name': _name.text.trim(),
        'phone': _phone.text.trim(),
        'address': _address.text.trim(),
      });
      if (mounted) setState(() => _notice = 'Profile updated.');
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _changeEmail() async {
    final auth = context.read<AuthController>();
    setState(() {
      _saving = true;
      _error = null;
      _notice = null;
    });
    try {
      await auth.requestEmailChange(_newEmail.text.trim());
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => const VerifyEmailScreen()),
      );
      if (mounted) {
        final email = auth.user?['email']?.toString();
        if (email != null) setState(() => _email.text = email);
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _changePassword() async {
    setState(() {
      _saving = true;
      _error = null;
      _notice = null;
    });
    try {
      await context.read<AuthController>().api.post(
        'password',
        data: {
          'current_password': _currentPassword.text,
          'new_password': _newPassword.text,
        },
      );
      _currentPassword.clear();
      _newPassword.clear();
      if (mounted) setState(() => _notice = 'Password updated.');
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = context.watch<AuthController>().user ?? const {};
    return ListView(
      padding: const EdgeInsets.all(18),
      children: [
        Text(
          'Your profile',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 12),
        if (_error != null) InlineMessage(message: _error!),
        if (_notice != null) InlineMessage(message: _notice!, isError: false),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Account information',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 14),
                TextField(
                  controller: _name,
                  decoration: const InputDecoration(labelText: 'Full name'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _email,
                  readOnly: true,
                  decoration: const InputDecoration(
                    labelText: 'Verified email',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _phone,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(
                    labelText: 'Contact number',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _address,
                  maxLines: 2,
                  decoration: const InputDecoration(labelText: 'Address'),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: _saving ? null : _saveProfile,
                  child: const Text('Save profile'),
                ),
              ],
            ),
          ),
        ),
        Card(
          margin: const EdgeInsets.only(top: 12),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Change email',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 6),
                const Text(
                  'A verification code will be sent before the new address is used.',
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _newEmail,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(
                    labelText: 'New email address',
                  ),
                ),
                const SizedBox(height: 12),
                OutlinedButton(
                  onPressed: _saving ? null : _changeEmail,
                  child: const Text('Verify new email'),
                ),
              ],
            ),
          ),
        ),
        Card(
          margin: const EdgeInsets.only(top: 12),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Update password',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _currentPassword,
                  obscureText: _currentPasswordObscure,
                  decoration: InputDecoration(
                    labelText: 'Current password',
                    suffixIcon: IconButton(
                      tooltip: _currentPasswordObscure
                          ? 'Show password'
                          : 'Hide password',
                      onPressed: () => setState(
                        () => _currentPasswordObscure =
                            !_currentPasswordObscure,
                      ),
                      icon: Icon(
                        _currentPasswordObscure
                            ? Icons.visibility_outlined
                            : Icons.visibility_off_outlined,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _newPassword,
                  obscureText: _newPasswordObscure,
                  decoration: InputDecoration(
                    labelText: 'New password (at least 8 characters)',
                    suffixIcon: IconButton(
                      tooltip: _newPasswordObscure
                          ? 'Show password'
                          : 'Hide password',
                      onPressed: () => setState(
                        () => _newPasswordObscure = !_newPasswordObscure,
                      ),
                      icon: Icon(
                        _newPasswordObscure
                            ? Icons.visibility_outlined
                            : Icons.visibility_off_outlined,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                OutlinedButton(
                  onPressed: _saving ? null : _changePassword,
                  child: const Text('Update password'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text(
          'Signed in as ${user['role'] ?? 'user'}',
          style: const TextStyle(color: Colors.black54),
        ),
        const SizedBox(height: 10),
        OutlinedButton.icon(
          onPressed: () => context.read<AuthController>().logout(),
          icon: const Icon(Icons.logout),
          label: const Text('Sign out'),
          style: OutlinedButton.styleFrom(
            foregroundColor: const Color(0xFF8F3025),
          ),
        ),
      ],
    );
  }
}
