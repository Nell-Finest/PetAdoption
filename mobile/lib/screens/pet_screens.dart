import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:dio/dio.dart';

import '../core/api_client.dart';
import '../core/auth_controller.dart';
import '../core/helpers.dart';
import '../widgets/app_widgets.dart';

class PetBrowseScreen extends StatefulWidget {
  const PetBrowseScreen({super.key});

  @override
  State<PetBrowseScreen> createState() => _PetBrowseScreenState();
}

class _PetBrowseScreenState extends State<PetBrowseScreen> {
  final _searchController = TextEditingController();
  Timer? _debounce;
  List<Map<String, dynamic>> _pets = [];
  int _page = 1;
  int _perPage = 8;
  int _total = 0;
  int _totalPages = 1;
  bool _loading = true;
  String? _error;
  String _type = '';
  String _sort = 'newest';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _load({bool keepPage = false}) async {
    setState(() {
      _loading = true;
      _error = null;
      if (!keepPage) _page = 1;
    });
    try {
      final response = await context.read<AuthController>().api.get(
        'pets',
        query: {
          'page': _page,
          'per_page': _perPage,
          'search': _searchController.text.trim(),
          'type': _type,
          'sort': _sort,
        },
      );
      final rawPets = response['pets'];
      final pagination = response['pagination'];
      if (!mounted) return;
      setState(() {
        _pets = rawPets is List
            ? rawPets
                  .whereType<Map>()
                  .map((item) => Map<String, dynamic>.from(item))
                  .toList()
            : [];
        if (pagination is Map) {
          _page = int.tryParse(pagination['page'].toString()) ?? _page;
          _perPage =
              int.tryParse(pagination['per_page'].toString()) ?? _perPage;
          _total = int.tryParse(pagination['total'].toString()) ?? 0;
          _totalPages = int.tryParse(pagination['total_pages'].toString()) ?? 1;
        }
      });
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _searchChanged(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () => _load());
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: () => _load(keepPage: true),
    child: ListView(
      padding: const EdgeInsets.fromLTRB(18, 8, 18, 26),
      children: [
        Text(
          'Find your new best friend',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 5),
        const Text(
          'Every pet deserves a loving home. Start with a meet-cute.',
          style: TextStyle(color: Colors.black54),
        ),
        const SizedBox(height: 17),
        LayoutBuilder(
          builder: (context, constraints) {
            final compact = constraints.maxWidth < 600;
            final search = TextField(
              controller: _searchController,
              onChanged: _searchChanged,
              decoration: const InputDecoration(
                hintText: 'Search name, breed or type',
                prefixIcon: Icon(Icons.search),
              ),
            );
            final type = DropdownButtonFormField<String>(
              initialValue: _type,
              decoration: const InputDecoration(labelText: 'Pet type'),
              items: const [
                DropdownMenuItem(value: '', child: Text('All types')),
                DropdownMenuItem(value: 'Dog', child: Text('Dogs')),
                DropdownMenuItem(value: 'Cat', child: Text('Cats')),
                DropdownMenuItem(value: 'Bird', child: Text('Birds')),
                DropdownMenuItem(value: 'Rabbit', child: Text('Rabbits')),
                DropdownMenuItem(value: 'Other', child: Text('Other')),
              ],
              onChanged: (value) {
                setState(() => _type = value ?? '');
                _load();
              },
            );
            final sort = DropdownButtonFormField<String>(
              initialValue: _sort,
              decoration: const InputDecoration(labelText: 'Sort by'),
              items: const [
                DropdownMenuItem(value: 'newest', child: Text('Newest')),
                DropdownMenuItem(value: 'name', child: Text('Name')),
                DropdownMenuItem(value: 'youngest', child: Text('Youngest')),
              ],
              onChanged: (value) {
                setState(() => _sort = value ?? 'newest');
                _load();
              },
            );
            if (compact) {
              return Column(
                children: [
                  search,
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(child: type),
                      const SizedBox(width: 10),
                      Expanded(child: sort),
                    ],
                  ),
                ],
              );
            }
            return Row(
              children: [
                Expanded(flex: 4, child: search),
                const SizedBox(width: 10),
                Expanded(flex: 2, child: type),
                const SizedBox(width: 10),
                Expanded(flex: 2, child: sort),
              ],
            );
          },
        ),
        const SizedBox(height: 15),
        if (_error != null) ...[
          InlineMessage(message: _error!),
          OutlinedButton.icon(
            onPressed: _load,
            icon: const Icon(Icons.refresh),
            label: const Text('Try again'),
          ),
        ],
        if (_loading)
          const SizedBox(
            height: 240,
            child: LoadingView(label: 'Finding pets...'),
          )
        else if (_pets.isEmpty)
          const SizedBox(
            height: 240,
            child: EmptyView(
              title: 'No pets found',
              message: 'Try another search or check back soon for new pets.',
            ),
          )
        else
          LayoutBuilder(
            builder: (context, constraints) {
              final columns = constraints.maxWidth >= 1000
                  ? 3
                  : constraints.maxWidth >= 620
                  ? 2
                  : 1;
              return GridView.builder(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                itemCount: _pets.length,
                gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: columns,
                  crossAxisSpacing: 14,
                  mainAxisSpacing: 14,
                  mainAxisExtent: columns == 1 ? 312 : 330,
                ),
                itemBuilder: (context, index) => _PetCard(
                  pet: _pets[index],
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) =>
                          PetDetailScreen(petId: _pets[index]['id']),
                    ),
                  ),
                ),
              );
            },
          ),
        if (!_loading && _total > 0) ...[
          const SizedBox(height: 15),
          Text(
            'Showing ${((_page - 1) * _perPage) + 1}–${((_page - 1) * _perPage + _pets.length).clamp(0, _total)} of $_total pets',
            textAlign: TextAlign.center,
            style: const TextStyle(color: Colors.black54),
          ),
          const SizedBox(height: 6),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              IconButton(
                tooltip: 'Previous page',
                onPressed: _page <= 1
                    ? null
                    : () {
                        setState(() => _page--);
                        _load(keepPage: true);
                      },
                icon: const Icon(Icons.chevron_left),
              ),
              Text('Page $_page of $_totalPages'),
              IconButton(
                tooltip: 'Next page',
                onPressed: _page >= _totalPages
                    ? null
                    : () {
                        setState(() => _page++);
                        _load(keepPage: true);
                      },
                icon: const Icon(Icons.chevron_right),
              ),
            ],
          ),
        ],
      ],
    ),
  );
}

class _PetCard extends StatelessWidget {
  const _PetCard({required this.pet, required this.onTap});

  final Map<String, dynamic> pet;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final image = petImageUrl(context, pet['photo']?.toString());
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: image.isEmpty
                  ? const ColoredBox(
                      color: Color(0xFFE7ECE5),
                      child: Icon(Icons.pets, size: 44, color: Colors.black38),
                    )
                  : CachedNetworkImage(
                      imageUrl: image,
                      fit: BoxFit.cover,
                      placeholder: (_, _) => const ColoredBox(
                        color: Color(0xFFE7ECE5),
                        child: Center(child: CircularProgressIndicator()),
                      ),
                      errorWidget: (_, _, _) => const ColoredBox(
                        color: Color(0xFFE7ECE5),
                        child: Icon(
                          Icons.pets,
                          size: 44,
                          color: Colors.black38,
                        ),
                      ),
                    ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(15, 12, 15, 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          pet['name']?.toString() ?? 'Pet',
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(fontWeight: FontWeight.w800),
                        ),
                      ),
                      const Icon(Icons.arrow_forward, size: 18),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    [
                      pet['type'],
                      if ((pet['breed']?.toString() ?? '').isNotEmpty)
                        pet['breed'],
                    ].join(' · '),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: Colors.black54),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 7,
                    children: [
                      _PetTag(petAge(pet['age_months'])),
                      _PetTag(pet['gender']?.toString() ?? '—'),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _PetTag extends StatelessWidget {
  const _PetTag(this.label);

  final String label;

  @override
  Widget build(BuildContext context) => Chip(
    visualDensity: VisualDensity.compact,
    label: Text(label, style: const TextStyle(fontSize: 11)),
    backgroundColor: const Color(0xFFF0F3EE),
    side: BorderSide.none,
  );
}

class PetDetailScreen extends StatefulWidget {
  const PetDetailScreen({super.key, required this.petId});

  final Object? petId;

  @override
  State<PetDetailScreen> createState() => _PetDetailScreenState();
}

class _PetDetailScreenState extends State<PetDetailScreen> {
  Map<String, dynamic>? _pet;
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final response = await context.read<AuthController>().api.get(
        'pet',
        query: {'id': widget.petId},
      );
      final pet = response['pet'];
      if (mounted) {
        setState(() {
          _pet = pet is Map ? Map<String, dynamic>.from(pet) : null;
          _loading = false;
        });
      }
    } on ApiException catch (error) {
      if (mounted) {
        setState(() {
          _error = error.message;
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Scaffold(body: LoadingView());
    if (_pet == null) {
      return Scaffold(
        appBar: AppBar(),
        body: EmptyView(
          title: 'Pet unavailable',
          message: _error ?? 'This pet could not be loaded.',
        ),
      );
    }
    final pet = _pet!;
    final image = petImageUrl(context, pet['photo']?.toString());
    final isOwnPet = pet['is_own_pet'] == true;
    return Scaffold(
      appBar: AppBar(title: Text(pet['name']?.toString() ?? 'Pet details')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(18, 6, 18, 28),
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(20),
            child: AspectRatio(
              aspectRatio: 1.4,
              child: image.isEmpty
                  ? const ColoredBox(
                      color: Color(0xFFE7ECE5),
                      child: Icon(Icons.pets, size: 60),
                    )
                  : CachedNetworkImage(
                      imageUrl: image,
                      fit: BoxFit.cover,
                      errorWidget: (_, _, _) => const ColoredBox(
                        color: Color(0xFFE7ECE5),
                        child: Icon(Icons.pets, size: 60),
                      ),
                    ),
            ),
          ),
          const SizedBox(height: 18),
          Text(
            pet['name']?.toString() ?? 'Pet',
            style: Theme.of(context).textTheme.headlineMedium
                ?.copyWith(fontWeight: FontWeight.w800),
          ),
          Text(
            '${pet['type'] ?? 'Pet'}${(pet['breed']?.toString() ?? '').isNotEmpty ? ' · ${pet['breed']}' : ''}',
            style: const TextStyle(color: Colors.black54),
          ),
          const SizedBox(height: 18),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Wrap(
                spacing: 24,
                runSpacing: 18,
                children: [
                  _DetailValue('Age', petAge(pet['age_months'])),
                  _DetailValue('Gender', displayValue(pet['gender'])),
                  _DetailValue('Size', displayValue(pet['size'])),
                  _DetailValue('Color', displayValue(pet['color'])),
                  _DetailValue(
                    'Vaccination',
                    displayValue(pet['vaccination_status']),
                  ),
                  _DetailValue(
                    'Spayed/neutered',
                    displayValue(pet['neutered_status']),
                  ),
                  _DetailValue('Health', displayValue(pet['health_info'])),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          _DetailSection(
            title: 'About ${pet['name']}',
            content: pet['description'],
          ),
          if (pet['is_own_pet'] == true || pet['rehoming_reason'] != null)
            _DetailSection(
              title: 'Rehoming information',
              content: pet['rehoming_reason'],
            ),
          if (pet['photos'] is List && (pet['photos'] as List).length > 1)
            SizedBox(
              height: 100,
              child: ListView(
                scrollDirection: Axis.horizontal,
                children: [
                  for (final photo in pet['photos'] as List)
                    Padding(
                      padding: const EdgeInsets.only(right: 10),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: CachedNetworkImage(
                          imageUrl: petImageUrl(context, photo.toString()),
                          width: 120,
                          fit: BoxFit.cover,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          const SizedBox(height: 12),
          if (!isOwnPet && pet['status'] == 'Available')
            FilledButton.icon(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => AdoptionApplicationScreen(pet: pet),
                ),
              ),
              icon: const Icon(Icons.favorite_outline),
              label: const Text('Adopt This Pet'),
            )
          else if (isOwnPet)
            const InlineMessage(
              message:
                  'This is your own submission. You cannot apply to adopt it.',
              isError: false,
            ),
        ],
      ),
    );
  }
}

class _DetailValue extends StatelessWidget {
  const _DetailValue(this.title, this.value);

  final String title;
  final String value;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 130,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: const TextStyle(fontSize: 12, color: Colors.black54),
        ),
        const SizedBox(height: 3),
        Text(value, style: const TextStyle(fontWeight: FontWeight.w600)),
      ],
    ),
  );
}

class _DetailSection extends StatelessWidget {
  const _DetailSection({required this.title, required this.content});

  final String title;
  final Object? content;

  @override
  Widget build(BuildContext context) => Card(
    margin: const EdgeInsets.only(bottom: 10),
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 7),
          Text(displayValue(content), style: const TextStyle(height: 1.4)),
        ],
      ),
    ),
  );
}

class AdoptionApplicationScreen extends StatefulWidget {
  const AdoptionApplicationScreen({super.key, required this.pet});

  final Map<String, dynamic> pet;

  @override
  State<AdoptionApplicationScreen> createState() =>
      _AdoptionApplicationScreenState();
}

class _AdoptionApplicationScreenState extends State<AdoptionApplicationScreen> {
  final _formKey = GlobalKey<FormState>();
  final Map<String, TextEditingController> _fields = {};
  PlatformFile? _validId;
  PlatformFile? _proofOfAddress;
  PlatformFile? _homePhoto;
  bool _hasOtherPets = false;
  bool _fencedYard = false;
  bool _householdAgrees = false;
  bool _ownedPetBefore = false;
  bool _currentlyHasPets = false;
  bool _canProvideCare = false;
  bool _medicalCare = false;
  bool _lifetime = false;
  bool _monitoring = false;
  bool _terms = false;
  String _gender = 'Prefer not to say';
  String _housing = 'House';
  String _ownership = 'Owned';
  bool _busy = false;
  String? _error;
  bool _submitted = false;

  TextEditingController _controller(String key, [String initial = '']) =>
      _fields.putIfAbsent(key, () => TextEditingController(text: initial));

  @override
  void initState() {
    super.initState();
    final user = context.read<AuthController>().user ?? const {};
    _controller('applicant_full_name', user['full_name']?.toString() ?? '');
    _controller('applicant_email', user['email']?.toString() ?? '');
    _controller('applicant_phone', user['phone']?.toString() ?? '');
    _controller('applicant_address', user['address']?.toString() ?? '');
  }

  @override
  void dispose() {
    for (final field in _fields.values) {
      field.dispose();
    }
    super.dispose();
  }

  Future<PlatformFile?> _chooseDocument() async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: const ['jpg', 'jpeg', 'png', 'pdf'],
      withData: true,
    );
    return result?.files.single;
  }

  Future<MultipartFile> _asMultipart(PlatformFile file) async {
    if (file.bytes != null) {
      return MultipartFile.fromBytes(file.bytes!, filename: file.name);
    }
    if (file.path != null) {
      return MultipartFile.fromFile(file.path!, filename: file.name);
    }
    throw const ApiException('The selected file could not be read.');
  }

  Future<void> _submit() async {
    setState(() => _error = null);
    if (!_formKey.currentState!.validate()) return;
    if (_validId == null) {
      setState(
        () => _error = 'Upload a valid ID before submitting your application.',
      );
      return;
    }
    if (!_householdAgrees ||
        !_canProvideCare ||
        !_medicalCare ||
        !_lifetime ||
        !_terms) {
      setState(
        () => _error = 'Confirm the household, care, medical, lifetime, and terms commitments.',
      );
      return;
    }
    setState(() => _busy = true);
    final api = context.read<AuthController>().api;
    try {
      final data = <String, dynamic>{
        for (final entry in _fields.entries) entry.key: entry.value.text.trim(),
        'pet_id': widget.pet['id'].toString(),
        'applicant_gender': _gender,
        'housing_type': _housing,
        'home_ownership': _ownership,
        'household_members': int.parse(_controller('household_members').text),
        'hours_alone': int.parse(_controller('hours_alone').text),
        'has_other_pets': _hasOtherPets,
        'fenced_yard': _fencedYard,
        'household_agrees': _householdAgrees,
        'owned_pet_before': _ownedPetBefore,
        'currently_has_pets': _currentlyHasPets,
        'can_provide_care': _canProvideCare,
        'willing_medical_care': _medicalCare,
        'lifetime_commitment': _lifetime,
        'post_adoption_monitoring': _monitoring,
        'terms_accepted': _terms,
        'valid_id': await _asMultipart(_validId!),
        if (_proofOfAddress != null)
          'proof_of_address': await _asMultipart(_proofOfAddress!),
        if (_homePhoto != null) 'home_photo': await _asMultipart(_homePhoto!),
      };
      await api.post('applications', data: FormData.fromMap(data));
      if (mounted) setState(() => _submitted = true);
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (error) {
      if (mounted) {
        setState(
          () => _error = 'Please check the application values and try again.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_submitted) {
      return Scaffold(
        appBar: AppBar(),
        body: const EmptyView(
          title: 'Application submitted',
          message: 'Your application is with the adoption team. You can track its status in Applications.',
          icon: Icons.check_circle_outline,
        ),
      );
    }
    return Scaffold(
      appBar: AppBar(title: Text('Adopt ${widget.pet['name']}')),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(18, 6, 18, 30),
          children: [
            Text(
              'Adoption application',
              style: Theme.of(context).textTheme.headlineSmall
                  ?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 7),
            Text('Apply to welcome ${widget.pet['name']} into your home.'),
            const SizedBox(height: 16),
            if (_error != null) InlineMessage(message: _error!),
            _formSection('Your information', [
              _text('applicant_full_name', 'Full name'),
              _text(
                'applicant_email',
                'Email address',
                keyboardType: TextInputType.emailAddress,
              ),
              _text(
                'applicant_phone',
                'Contact number',
                keyboardType: TextInputType.phone,
              ),
              _text('applicant_address', 'Complete address', maxLines: 2),
              _text(
                'applicant_age',
                'Age (18 or older)',
                keyboardType: TextInputType.number,
              ),
              _dropdown('Gender', _gender, const [
                'Female',
                'Male',
                'Non-binary',
                'Other',
                'Prefer not to say',
              ], (value) => setState(() => _gender = value)),
              _text('occupation', 'Occupation'),
            ]),
            _formSection('Home and household', [
              _dropdown('Type of residence', _housing, const [
                'House',
                'Apartment',
                'Condominium',
                'Other',
              ], (value) => setState(() => _housing = value)),
              _dropdown('Home ownership', _ownership, const [
                'Owned',
                'Rented',
              ], (value) => setState(() => _ownership = value)),
              _text(
                'household_members',
                'Household members',
                keyboardType: TextInputType.number,
              ),
              _text(
                'hours_alone',
                'Hours pet will be alone daily',
                keyboardType: TextInputType.number,
              ),
              _switch(
                'Fenced yard available',
                _fencedYard,
                (v) => setState(() => _fencedYard = v),
              ),
              _switch(
                'Household agrees to adopt',
                _householdAgrees,
                (v) => setState(() => _householdAgrees = v),
              ),
              _switch(
                'Other pets in the home',
                _hasOtherPets,
                (v) => setState(() => _hasOtherPets = v),
              ),
              if (_hasOtherPets)
                _text(
                  'other_pets_details',
                  'Describe your other pets',
                  maxLines: 3,
                ),
              _switch(
                'Currently has pets',
                _currentlyHasPets,
                (v) => setState(() => _currentlyHasPets = v),
              ),
              _text('caregiver_name', 'Caregiver if you are away'),
            ]),
            _formSection('Pet care and commitment', [
              _text(
                'reason_for_pet',
                'Why are you interested in this pet?',
                maxLines: 3,
                minLength: 20,
              ),
              _text(
                'reason',
                'How will you provide a safe, lifelong home?',
                maxLines: 4,
                minLength: 20,
              ),
              _switch(
                'Previous pet ownership experience',
                _ownedPetBefore,
                (v) => setState(() => _ownedPetBefore = v),
              ),
              _switch(
                'Able to provide daily care',
                _canProvideCare,
                (v) => setState(() => _canProvideCare = v),
              ),
              _switch(
                'Will provide veterinary care',
                _medicalCare,
                (v) => setState(() => _medicalCare = v),
              ),
              _switch(
                'Commit to the pet for its lifetime',
                _lifetime,
                (v) => setState(() => _lifetime = v),
              ),
              _switch(
                'Agree to post-adoption check-ins',
                _monitoring,
                (v) => setState(() => _monitoring = v),
              ),
            ]),
            _formSection('Required documents', [
              _filePicker(
                'Valid ID *',
                _validId,
                (file) => setState(() => _validId = file),
              ),
              _filePicker(
                'Proof of address (optional)',
                _proofOfAddress,
                (file) => setState(() => _proofOfAddress = file),
              ),
              _filePicker(
                'Home photo (optional)',
                _homePhoto,
                (file) => setState(() => _homePhoto = file),
              ),
            ]),
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: _terms,
              onChanged: (value) => setState(() => _terms = value ?? false),
              title: const Text(
                'I accept the adoption terms and responsible ownership agreement.',
              ),
              controlAffinity: ListTileControlAffinity.leading,
            ),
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
                  : const Text('Submit Adoption Application'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _formSection(String title, List<Widget> children) => Card(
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
    int minLength = 0,
  }) => TextFormField(
    controller: _controller(key),
    keyboardType: keyboardType,
    maxLines: maxLines,
    validator: (value) {
      final text = value?.trim() ?? '';
      if (text.isEmpty) return 'This field is required.';
      if (minLength > 0 && text.length < minLength) {
        return 'Enter at least $minLength characters.';
      }
      if (key == 'applicant_age') {
        final age = int.tryParse(text);
        if (age == null || age < 18) return 'Applicants must be at least 18.';
      }
      if (key == 'household_members') {
        final count = int.tryParse(text);
        if (count == null || count < 1 || count > 30) {
          return 'Enter a number from 1 to 30.';
        }
      }
      if (key == 'hours_alone') {
        final hours = int.tryParse(text);
        if (hours == null || hours < 0 || hours > 24) {
          return 'Enter a number from 0 to 24.';
        }
      }
      return null;
    },
    decoration: InputDecoration(labelText: label),
  );

  Widget _dropdown(
    String label,
    String current,
    List<String> items,
    ValueChanged<String> onChanged,
  ) => DropdownButtonFormField<String>(
    initialValue: current,
    decoration: InputDecoration(labelText: label),
    items: [
      for (final item in items)
        DropdownMenuItem(value: item, child: Text(item)),
    ],
    onChanged: (value) {
      if (value != null) onChanged(value);
    },
  );

  Widget _switch(String title, bool value, ValueChanged<bool> onChanged) =>
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        title: Text(title, style: const TextStyle(fontSize: 14)),
        value: value,
        onChanged: onChanged,
      );

  Widget _filePicker(
    String title,
    PlatformFile? file,
    ValueChanged<PlatformFile?> onSelected,
  ) => OutlinedButton.icon(
    onPressed: () async {
      try {
        onSelected(await _chooseDocument());
      } on Exception catch (_) {
        if (mounted) {
          setState(() => _error = 'Could not open the document picker.');
        }
      }
    },
    icon: Icon(file == null ? Icons.upload_file : Icons.check_circle_outline),
    label: Text(
      file?.name ?? title,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
    ),
  );
}
