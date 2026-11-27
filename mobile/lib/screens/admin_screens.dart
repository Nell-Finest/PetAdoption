import 'package:fl_chart/fl_chart.dart';

import 'dart:typed_data';

import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/app_theme.dart';
import '../core/auth_controller.dart';
import '../core/helpers.dart';
import '../core/pdf_service.dart';
import '../widgets/app_widgets.dart';

class AnalyticsScreen extends StatefulWidget {
  const AnalyticsScreen({super.key});

  @override
  State<AnalyticsScreen> createState() => _AnalyticsScreenState();
}

class _AnalyticsScreenState extends State<AnalyticsScreen> {
  Map<String, dynamic> _analytics = {};
  bool _loading = true;
  String? _error;
  String _period = 'last_30_days';
  DateTime? _from;
  DateTime? _to;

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
      final api = context.read<AuthController>().api;
      final query = <String, Object?>{'period': _period};
      if (_period == 'custom' && _from != null && _to != null) {
        query['from'] = DateFormat('yyyy-MM-dd').format(_from!);
        query['to'] = DateFormat('yyyy-MM-dd').format(_to!);
      }
      final response = await api.get('analytics', query: query);
      final data = response['analytics'];
      if (mounted) {
        setState(
          () => _analytics = data is Map ? Map<String, dynamic>.from(data) : {},
        );
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _selectPeriod(String value) async {
    if (value == 'custom') {
      final range = await showDateRangePicker(
        context: context,
        firstDate: DateTime(2000),
        lastDate: DateTime.now(),
        initialDateRange: _from != null && _to != null
            ? DateTimeRange(start: _from!, end: _to!)
            : null,
      );
      if (!mounted || range == null) return;
      setState(() {
        _period = value;
        _from = range.start;
        _to = range.end;
      });
    } else {
      setState(() {
        _period = value;
        _from = null;
        _to = null;
      });
    }
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final totals = _asMap(_analytics['all_time_totals']);
    final changes = _asMap(_analytics['percentage_changes']);
    final trends = _asList(_analytics['trends']);
    final byType = _asList(_asMap(_analytics['pets'])['by_type']);
    final byStatus = _asList(
      _asMap(_analytics['adoptions'])['by_application_status'],
    );
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          Text(
            'System overview',
            style: Theme.of(context).textTheme.headlineSmall
                ?.copyWith(fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 5),
          const Text(
            'Live reporting from the adoption, rehoming, and account records.',
          ),
          const SizedBox(height: 14),
          DropdownButtonFormField<String>(
            initialValue: _period,
            decoration: const InputDecoration(labelText: 'Reporting period'),
            items: const [
              DropdownMenuItem(value: 'today', child: Text('Today')),
              DropdownMenuItem(value: 'yesterday', child: Text('Yesterday')),
              DropdownMenuItem(
                value: 'last_7_days',
                child: Text('Last 7 days'),
              ),
              DropdownMenuItem(
                value: 'last_30_days',
                child: Text('Last 30 days'),
              ),
              DropdownMenuItem(value: 'this_month', child: Text('This month')),
              DropdownMenuItem(value: 'last_month', child: Text('Last month')),
              DropdownMenuItem(value: 'this_year', child: Text('This year')),
              DropdownMenuItem(value: 'custom', child: Text('Custom range')),
            ],
            onChanged: (value) {
              if (value == null) return;
              _selectPeriod(value);
            },
          ),
          if (_period == 'custom' && _from != null && _to != null)
            Padding(
              padding: const EdgeInsets.only(top: 7),
              child: Text(
                '${DateFormat('MMM d, yyyy').format(_from!)} - ${DateFormat('MMM d, yyyy').format(_to!)}',
                style: const TextStyle(color: Colors.black54),
              ),
            ),
          const SizedBox(height: 13),
          if (_error != null) InlineMessage(message: _error!),
          if (_loading)
            const SizedBox(
              height: 280,
              child: LoadingView(label: 'Refreshing analytics...'),
            )
          else ...[
            const Padding(
              padding: EdgeInsets.only(bottom: 10),
              child: Text(
                'Counts show all-time totals; percentage changes use the selected period.',
                style: TextStyle(color: Colors.black54, fontSize: 12),
              ),
            ),
            LayoutBuilder(
              builder: (context, constraints) {
                final columns = constraints.maxWidth > 900
                    ? 4
                    : constraints.maxWidth > 580
                    ? 3
                    : 2;
                final metrics = <_Metric>[
                  _Metric(
                    'Registered users',
                    totals['registered_users'],
                    Icons.people_alt_outlined,
                    'registered_users',
                    changes,
                  ),
                  _Metric(
                    'Verified accounts',
                    totals['verified_users'],
                    Icons.verified_outlined,
                    'verified_users',
                    changes,
                  ),
                  _Metric(
                    'Unverified accounts',
                    totals['unverified_users'],
                    Icons.mark_email_unread_outlined,
                    'unverified_users',
                    changes,
                  ),
                  _Metric(
                    'Pets listed',
                    totals['total_pets'],
                    Icons.pets_outlined,
                    'total_pets',
                    changes,
                  ),
                  _Metric(
                    'Available pets',
                    totals['available_pets'],
                    Icons.home_outlined,
                    'available_pets',
                    changes,
                  ),
                  _Metric(
                    'Pending submissions',
                    totals['pending_submissions'],
                    Icons.hourglass_top,
                    'pending_submissions',
                    changes,
                  ),
                  _Metric(
                    'More info needed',
                    totals['needs_information_submissions'],
                    Icons.help_outline,
                    'needs_information_submissions',
                    changes,
                  ),
                  _Metric(
                    'Approved submissions',
                    totals['approved_submissions'],
                    Icons.check_circle_outline,
                    'approved_submissions',
                    changes,
                  ),
                  _Metric(
                    'Rejected submissions',
                    totals['rejected_submissions'],
                    Icons.block_outlined,
                    'rejected_submissions',
                    changes,
                  ),
                  _Metric(
                    'Applications',
                    totals['total_applications'],
                    Icons.assignment_outlined,
                    'total_applications',
                    changes,
                  ),
                  _Metric(
                    'Pending applications',
                    totals['pending_applications'],
                    Icons.pending_actions,
                    'pending_applications',
                    changes,
                  ),
                  _Metric(
                    'Approved applications',
                    totals['approved_applications'],
                    Icons.thumb_up_alt_outlined,
                    'approved_applications',
                    changes,
                  ),
                  _Metric(
                    'Completed adoptions',
                    totals['recorded_adoptions'],
                    Icons.favorite_outline,
                    'recorded_adoptions',
                    changes,
                  ),
                  _Metric(
                    'Successfully rehomed',
                    totals['successfully_rehomed_pets'],
                    Icons.volunteer_activism_outlined,
                    'successfully_rehomed_pets',
                    changes,
                  ),
                ];
                return GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  itemCount: metrics.length,
                  gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: columns,
                    crossAxisSpacing: 10,
                    mainAxisSpacing: 10,
                    mainAxisExtent: 118,
                  ),
                  itemBuilder: (context, index) =>
                      _MetricCard(metric: metrics[index]),
                );
              },
            ),
            const SizedBox(height: 15),
            _ChartCard(
              title: 'Applications and adoptions',
              subtitle: 'Activity within the selected reporting period',
              child: trends.isEmpty
                  ? const Text('No activity in this reporting period.')
                  : SizedBox(height: 220, child: _MonthlyChart(rows: trends)),
            ),
            _ChartCard(
              title: 'Pet categories',
              subtitle: 'Registered pets by type',
              child: byType.isEmpty
                  ? const Text('No pet category data.')
                  : SizedBox(
                      height: 220,
                      child: _DistributionChart(rows: byType),
                    ),
            ),
            _ChartCard(
              title: 'Application statuses',
              subtitle: 'Adoption process distribution',
              child: byStatus.isEmpty
                  ? const Text('No application data.')
                  : SizedBox(height: 240, child: _StatusChart(rows: byStatus)),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                OutlinedButton.icon(
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => const AdminActivityScreen(),
                    ),
                  ),
                  icon: const Icon(Icons.history),
                  label: const Text('Admin activity'),
                ),
                OutlinedButton.icon(
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => const UserManagementScreen(),
                    ),
                  ),
                  icon: const Icon(Icons.manage_accounts_outlined),
                  label: const Text('Manage users'),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  static Map<String, dynamic> _asMap(Object? value) =>
      value is Map ? Map<String, dynamic>.from(value) : {};

  static List<Map<String, dynamic>> _asList(Object? value) => value is List
      ? value
            .whereType<Map>()
            .map((row) => Map<String, dynamic>.from(row))
            .toList()
      : [];
}

class _Metric {
  const _Metric(this.label, this.value, this.icon, this.key, this.changes);

  final String label;
  final Object? value;
  final IconData icon;
  final String key;
  final Map<String, dynamic> changes;

  String get delta {
    final change = changes[key];
    if (change == null) return 'New in selected period';
    final number = double.tryParse(change.toString());
    if (number == null) return 'No change';
    return '${number >= 0 ? '+' : ''}${number.toStringAsFixed(number.truncateToDouble() == number ? 0 : 1)}% vs previous';
  }
}

class _MetricCard extends StatelessWidget {
  const _MetricCard({required this.metric});

  final _Metric metric;

  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Row(
            children: [
              Icon(metric.icon, size: 19, color: AppTheme.green),
              const Spacer(),
              Text(
                '${metric.value ?? 0}',
                style: const TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 18,
                ),
              ),
            ],
          ),
          Text(
            metric.label,
            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
          ),
          Text(
            metric.delta,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 10, color: Colors.black54),
          ),
        ],
      ),
    ),
  );
}

class _ChartCard extends StatelessWidget {
  const _ChartCard({
    required this.title,
    required this.subtitle,
    required this.child,
  });

  final String title;
  final String subtitle;
  final Widget child;

  @override
  Widget build(BuildContext context) => Card(
    margin: const EdgeInsets.only(bottom: 12),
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
          const SizedBox(height: 3),
          Text(
            subtitle,
            style: const TextStyle(color: Colors.black54, fontSize: 12),
          ),
          const SizedBox(height: 16),
          child,
        ],
      ),
    ),
  );
}

class _MonthlyChart extends StatelessWidget {
  const _MonthlyChart({required this.rows});

  final List<Map<String, dynamic>> rows;

  @override
  Widget build(BuildContext context) {
    final applications = <FlSpot>[];
    final adoptions = <FlSpot>[];
    final titleInterval = (rows.length / 5).ceil().clamp(1, rows.length);
    var maxY = 1.0;
    for (var index = 0; index < rows.length; index++) {
      final appCount =
          double.tryParse(rows[index]['applications'].toString()) ?? 0;
      final adoptionCount =
          double.tryParse(rows[index]['adoptions'].toString()) ?? 0;
      applications.add(FlSpot(index.toDouble(), appCount));
      adoptions.add(FlSpot(index.toDouble(), adoptionCount));
      if (appCount > maxY) maxY = appCount;
      if (adoptionCount > maxY) maxY = adoptionCount;
    }
    return LineChart(
      LineChartData(
        minY: 0,
        maxY: maxY + 1,
        gridData: const FlGridData(show: true, drawVerticalLine: false),
        borderData: FlBorderData(show: false),
        titlesData: FlTitlesData(
          topTitles: const AxisTitles(
            sideTitles: SideTitles(showTitles: false),
          ),
          rightTitles: const AxisTitles(
            sideTitles: SideTitles(showTitles: false),
          ),
          leftTitles: const AxisTitles(
            sideTitles: SideTitles(showTitles: true, reservedSize: 28),
          ),
          bottomTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              reservedSize: 26,
              getTitlesWidget: (value, meta) {
                final index = value.toInt();
                if (index < 0 || index >= rows.length) {
                  return const SizedBox.shrink();
                }
                if (index % titleInterval != 0 && index != rows.length - 1) {
                  return const SizedBox.shrink();
                }
                final bucket = rows[index]['bucket']?.toString() ?? '';
                return Padding(
                  padding: const EdgeInsets.only(top: 7),
                  child: Text(
                    bucket.length >= 10
                        ? bucket.substring(5)
                        : bucket.length >= 7
                        ? bucket.substring(5)
                        : bucket,
                    style: const TextStyle(fontSize: 10),
                  ),
                );
              },
            ),
          ),
        ),
        lineBarsData: [
          LineChartBarData(
            spots: applications,
            isCurved: true,
            color: AppTheme.green,
            barWidth: 3,
            dotData: const FlDotData(show: false),
          ),
          LineChartBarData(
            spots: adoptions,
            isCurved: true,
            color: const Color(0xFFD19A53),
            barWidth: 3,
            dotData: const FlDotData(show: false),
          ),
        ],
      ),
    );
  }
}

class _DistributionChart extends StatelessWidget {
  const _DistributionChart({required this.rows});

  final List<Map<String, dynamic>> rows;

  static const _colors = [
    AppTheme.green,
    Color(0xFFD19A53),
    Color(0xFF698BA3),
    Color(0xFFA8757B),
    Color(0xFF8A9B6E),
  ];

  @override
  Widget build(BuildContext context) {
    final sections = <PieChartSectionData>[];
    for (var index = 0; index < rows.length; index++) {
      sections.add(
        PieChartSectionData(
          value: double.tryParse(rows[index]['count'].toString()) ?? 0,
          title: rows[index]['type']?.toString() ?? '',
          color: _colors[index % _colors.length],
          radius: 74,
          titleStyle: const TextStyle(
            fontSize: 10,
            color: Colors.white,
            fontWeight: FontWeight.w700,
          ),
        ),
      );
    }
    return PieChart(PieChartData(sections: sections, centerSpaceRadius: 28));
  }
}

class _StatusChart extends StatelessWidget {
  const _StatusChart({required this.rows});

  final List<Map<String, dynamic>> rows;

  @override
  Widget build(BuildContext context) {
    final groups = <BarChartGroupData>[];
    var maxY = 1.0;
    for (var index = 0; index < rows.length; index++) {
      final count = double.tryParse(rows[index]['count'].toString()) ?? 0;
      if (count > maxY) maxY = count;
      groups.add(
        BarChartGroupData(
          x: index,
          barRods: [
            BarChartRodData(
              toY: count,
              color: AppTheme.green,
              width: 18,
              borderRadius: BorderRadius.circular(4),
            ),
          ],
        ),
      );
    }
    return BarChart(
      BarChartData(
        maxY: maxY + 1,
        gridData: const FlGridData(show: true, drawVerticalLine: false),
        borderData: FlBorderData(show: false),
        titlesData: FlTitlesData(
          topTitles: const AxisTitles(
            sideTitles: SideTitles(showTitles: false),
          ),
          rightTitles: const AxisTitles(
            sideTitles: SideTitles(showTitles: false),
          ),
          leftTitles: const AxisTitles(
            sideTitles: SideTitles(showTitles: true, reservedSize: 28),
          ),
          bottomTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              reservedSize: 38,
              getTitlesWidget: (value, meta) {
                final index = value.toInt();
                if (index < 0 || index >= rows.length) {
                  return const SizedBox.shrink();
                }
                final label = rows[index]['status']?.toString() ?? '';
                return Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(label, style: const TextStyle(fontSize: 9)),
                );
              },
            ),
          ),
        ),
        barGroups: groups,
      ),
    );
  }
}

class ApplicationQueueScreen extends StatefulWidget {
  const ApplicationQueueScreen({super.key});

  @override
  State<ApplicationQueueScreen> createState() => _ApplicationQueueScreenState();
}

class _ApplicationQueueScreenState extends State<ApplicationQueueScreen> {
  List<Map<String, dynamic>> _applications = [];
  bool _loading = true;
  String? _error;
  String? _workingId;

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
      final rows = response['applications'];
      if (mounted) {
        setState(
          () => _applications = rows is List
              ? rows
                    .whereType<Map>()
                    .map((row) => Map<String, dynamic>.from(row))
                    .toList()
              : [],
        );
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _changeStatus(Map<String, dynamic> item) async {
    final id = item['id'];
    final api = context.read<AuthController>().api;
    String status = item['status']?.toString() ?? 'Pending';
    final remarks = TextEditingController();
    final selected = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (sheetContext) => Padding(
        padding: EdgeInsets.fromLTRB(
          20,
          20,
          20,
          MediaQuery.of(sheetContext).viewInsets.bottom + 22,
        ),
        child: StatefulBuilder(
          builder: (context, setSheetState) => Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Update ${item['application_code']}',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 14),
              DropdownButtonFormField<String>(
                initialValue: status,
                decoration: const InputDecoration(
                  labelText: 'Application status',
                ),
                items: const [
                  DropdownMenuItem(value: 'Pending', child: Text('Pending')),
                  DropdownMenuItem(
                    value: 'Under Review',
                    child: Text('Under Review'),
                  ),
                  DropdownMenuItem(
                    value: 'For Interview',
                    child: Text('For Interview'),
                  ),
                  DropdownMenuItem(value: 'Approved', child: Text('Approved')),
                  DropdownMenuItem(value: 'Rejected', child: Text('Rejected')),
                  DropdownMenuItem(
                    value: 'Completed',
                    child: Text('Completed'),
                  ),
                ],
                onChanged: (value) {
                  if (value != null) setSheetState(() => status = value);
                },
              ),
              const SizedBox(height: 10),
              TextField(
                controller: remarks,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'Applicant update (optional)',
                ),
              ),
              const SizedBox(height: 14),
              FilledButton(
                onPressed: () => Navigator.of(sheetContext).pop(status),
                child: const Text('Save status'),
              ),
            ],
          ),
        ),
      ),
    );
    if (selected == null) {
      remarks.dispose();
      return;
    }
    setState(() {
      _workingId = id.toString();
      _error = null;
    });
    try {
      await api.post(
        'application',
        query: {'id': id},
        data: {'status': selected, 'staff_remarks': remarks.text.trim()},
      );
      await _load();
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      remarks.dispose();
      if (mounted) setState(() => _workingId = null);
    }
  }

  Future<void> _downloadPdf(Map<String, dynamic> item) async {
    final id = item['id'];
    setState(() {
      _workingId = id.toString();
      _error = null;
    });
    try {
      final api = context.read<AuthController>().api;
      final response = await api.get(
        'application',
        query: {'id': id, 'pdf': 1},
      );
      final bytes = await PdfService.adoptionApplication(response);
      await Printing.layoutPdf(
        name: 'Adoption_Application_${item['application_code'] ?? id}.pdf',
        onLayout: (_) async => bytes,
      );
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (error) {
      if (mounted) {
        setState(() => _error = 'Unable to generate the application PDF.');
      }
    } finally {
      if (mounted) setState(() => _workingId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isAdmin = context.watch<AuthController>().user?['role'] == 'admin';
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          Text(
            'Adoption applications',
            style: Theme.of(context).textTheme.headlineSmall
                ?.copyWith(fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 6),
          const Text(
            'Review and manage applications. Pet owners can also see inquiries for their submissions.',
          ),
          const SizedBox(height: 14),
          if (_error != null) InlineMessage(message: _error!),
          if (_loading)
            const SizedBox(
              height: 240,
              child: LoadingView(label: 'Loading applications...'),
            )
          else if (_applications.isEmpty)
            const SizedBox(
              height: 260,
              child: EmptyView(
                title: 'No applications',
                message: 'New applications will appear here.',
                icon: Icons.assignment_outlined,
              ),
            )
          else
            for (final item in _applications)
              Card(
                margin: const EdgeInsets.only(bottom: 11),
                child: Padding(
                  padding: const EdgeInsets.all(15),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              '${item['application_code'] ?? 'Application'} · ${item['pet_name'] ?? 'Pet'}',
                              style: Theme.of(context).textTheme.titleMedium
                                  ?.copyWith(fontWeight: FontWeight.w700),
                            ),
                          ),
                          _StatusPill(item['status']?.toString() ?? 'Pending'),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        '${item['adopter_name'] ?? 'Applicant'} · ${item['adopter_email'] ?? ''}',
                        style: const TextStyle(
                          color: Colors.black54,
                          fontSize: 13,
                        ),
                      ),
                      Text(
                        'Submitted ${readableDate(item['created_at'])}',
                        style: const TextStyle(
                          color: Colors.black54,
                          fontSize: 12,
                        ),
                      ),
                      const SizedBox(height: 7),
                      Wrap(
                        spacing: 8,
                        children: [
                          TextButton.icon(
                            onPressed: _workingId == item['id'].toString()
                                ? null
                                : () => _changeStatus(item),
                            icon: const Icon(Icons.edit_outlined),
                            label: const Text('Manage'),
                          ),
                          if (isAdmin)
                            TextButton.icon(
                              onPressed: _workingId == item['id'].toString()
                                  ? null
                                  : () => _downloadPdf(item),
                              icon: const Icon(Icons.picture_as_pdf_outlined),
                              label: const Text('Download PDF'),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
        ],
      ),
    );
  }
}

class ReviewQueueScreen extends StatefulWidget {
  const ReviewQueueScreen({super.key});

  @override
  State<ReviewQueueScreen> createState() => _ReviewQueueScreenState();
}

class _ReviewQueueScreenState extends State<ReviewQueueScreen> {
  List<Map<String, dynamic>> _pets = [];
  bool _loading = true;
  String? _error;
  String? _workingId;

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
        query: {'review_status': 'queue'},
      );
      final rows = response['pets'];
      if (mounted) {
        setState(
          () => _pets = rows is List
              ? rows
                    .whereType<Map>()
                    .map((row) => Map<String, dynamic>.from(row))
                    .toList()
              : [],
        );
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _review(Map<String, dynamic> pet) async {
    final api = context.read<AuthController>().api;
    final note = TextEditingController(
      text: pet['review_note']?.toString() ?? '',
    );
    String decision = 'Approved';
    String? validation;
    final result = await showModalBottomSheet<({String status, String note})>(
      context: context,
      isScrollControlled: true,
      builder: (sheetContext) => Padding(
        padding: EdgeInsets.fromLTRB(
          20,
          20,
          20,
          MediaQuery.of(sheetContext).viewInsets.bottom + 22,
        ),
        child: StatefulBuilder(
          builder: (context, setSheetState) => Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Review ${pet['name']}',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 14),
              if (validation != null) InlineMessage(message: validation!),
              DropdownButtonFormField<String>(
                initialValue: decision,
                decoration: const InputDecoration(labelText: 'Decision'),
                items: const [
                  DropdownMenuItem(value: 'Approved', child: Text('Approve')),
                  DropdownMenuItem(value: 'Rejected', child: Text('Reject')),
                  DropdownMenuItem(
                    value: 'Needs More Information',
                    child: Text('Request more information'),
                  ),
                ],
                onChanged: (value) {
                  if (value != null) setSheetState(() => decision = value);
                },
              ),
              const SizedBox(height: 10),
              TextField(
                controller: note,
                maxLines: 3,
                decoration: InputDecoration(
                  labelText: decision == 'Approved'
                      ? 'Review note (optional)'
                      : 'Explain your decision',
                ),
              ),
              const SizedBox(height: 14),
              FilledButton(
                onPressed: () {
                  if (decision != 'Approved' && note.text.trim().isEmpty) {
                    setSheetState(
                      () => validation = decision == 'Rejected'
                          ? 'Add a reason before rejecting this submission.'
                          : 'Explain what information the owner should provide.',
                    );
                    return;
                  }
                  Navigator.of(sheetContext)
                      .pop((status: decision, note: note.text.trim()));
                },
                child: const Text('Save review'),
              ),
            ],
          ),
        ),
      ),
    );
    if (result == null) {
      note.dispose();
      return;
    }
    setState(() {
      _workingId = pet['id'].toString();
      _error = null;
    });
    try {
      await api.post(
        'owner-pet-review',
        query: {'id': pet['id']},
        data: {'review_status': result.status, 'review_note': result.note},
      );
      await _load();
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      note.dispose();
      if (mounted) setState(() => _workingId = null);
    }
  }

  Future<void> _downloadPdf(Map<String, dynamic> listedPet) async {
    final id = listedPet['id'];
    final api = context.read<AuthController>().api;
    setState(() {
      _workingId = id.toString();
      _error = null;
    });
    try {
      final response = await api.get(
        'owner-pets',
        query: {'id': id, 'review_status': 'queue'},
      );
      final raw = response['pets'];
      if (raw is! List || raw.isEmpty || raw.first is! Map) {
        throw const ApiException('The submission could not be loaded.');
      }
      final pet = Map<String, dynamic>.from(raw.first as Map);
      final images = <pw.ImageProvider>[];
      final photos = pet['photos'];
      if (photos is List) {
        for (final photo in photos) {
          final bytes = await api.getBytes(
            'rehoming-photo',
            query: {'pet_id': id, 'photo': photo},
          );
          images.add(pw.MemoryImage(bytes));
        }
      }
      final bytes = await PdfService.rehomingSubmission(pet, photos: images);
      await Printing.layoutPdf(
        name: 'Pet_Rehoming_REH-${id.toString().padLeft(6, '0')}.pdf',
        onLayout: (_) async => bytes,
      );
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (error) {
      if (mounted) {
        setState(() => _error = 'Unable to generate the rehoming PDF.');
      }
    } finally {
      if (mounted) setState(() => _workingId = null);
    }
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: _load,
    child: ListView(
      padding: const EdgeInsets.all(18),
      children: [
        Text(
          'Pet submission review',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        const Text(
          'Review owner details, pet information, photos, and submission history.',
        ),
        const SizedBox(height: 14),
        if (_error != null) InlineMessage(message: _error!),
        if (_loading)
          const SizedBox(
            height: 250,
            child: LoadingView(label: 'Loading review queue...'),
          )
        else if (_pets.isEmpty)
          const SizedBox(
            height: 280,
            child: EmptyView(
              title: 'Queue is clear',
              message: 'There are no pet submissions waiting for review.',
              icon: Icons.task_alt,
            ),
          )
        else
          for (final pet in _pets)
            Card(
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
                            pet['name']?.toString() ?? 'Pet submission',
                            style: Theme.of(context).textTheme.titleMedium
                                ?.copyWith(fontWeight: FontWeight.w700),
                          ),
                        ),
                        _StatusPill(
                          pet['review_status']?.toString() ?? 'Pending',
                        ),
                      ],
                    ),
                    const SizedBox(height: 5),
                    Text(
                      '${pet['type'] ?? ''} · ${pet['breed'] ?? ''} · Owner: ${pet['owner_name'] ?? '—'}',
                      style: const TextStyle(color: Colors.black54),
                    ),
                    Text(
                      '${pet['owner_email'] ?? ''} · ${pet['owner_phone'] ?? ''}',
                      style: const TextStyle(
                        color: Colors.black54,
                        fontSize: 12,
                      ),
                    ),
                    const SizedBox(height: 10),
                    if (pet['photos'] is List)
                      SizedBox(
                        height: 88,
                        child: ListView(
                          scrollDirection: Axis.horizontal,
                          children: [
                            for (final photo in pet['photos'] as List)
                              Padding(
                                padding: const EdgeInsets.only(right: 8),
                                child: _SecurePetPhoto(
                                  petId: pet['id'],
                                  path: photo.toString(),
                                ),
                              ),
                          ],
                        ),
                      ),
                    const SizedBox(height: 6),
                    Text(
                      '${pet['health_info'] ?? 'Health not provided'}\n${pet['description'] ?? ''}',
                      maxLines: 4,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(height: 1.35),
                    ),
                    Wrap(
                      spacing: 8,
                      children: [
                        TextButton.icon(
                          onPressed: _workingId == pet['id'].toString()
                              ? null
                              : () => _review(pet),
                          icon: const Icon(Icons.rate_review_outlined),
                          label: const Text('Review'),
                        ),
                        TextButton.icon(
                          onPressed: _workingId == pet['id'].toString()
                              ? null
                              : () => _downloadPdf(pet),
                          icon: const Icon(Icons.picture_as_pdf_outlined),
                          label: const Text('Download PDF'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
      ],
    ),
  );
}

class _SecurePetPhoto extends StatelessWidget {
  const _SecurePetPhoto({required this.petId, required this.path});

  final Object? petId;
  final String path;

  @override
  Widget build(BuildContext context) => FutureBuilder<Uint8List>(
    future: context.read<AuthController>().api.getBytes(
      'rehoming-photo',
      query: {'pet_id': petId, 'photo': path},
    ),
    builder: (context, snapshot) {
      if (snapshot.hasData) {
        return ClipRRect(
          borderRadius: BorderRadius.circular(9),
          child: Image.memory(
            snapshot.data!,
            width: 88,
            height: 88,
            fit: BoxFit.cover,
          ),
        );
      }
      return Container(
        width: 88,
        height: 88,
        decoration: BoxDecoration(
          color: const Color(0xFFE7ECE5),
          borderRadius: BorderRadius.circular(9),
        ),
        child: snapshot.hasError
            ? const Icon(Icons.broken_image_outlined)
            : const Center(child: CircularProgressIndicator(strokeWidth: 2)),
      );
    },
  );
}

class AdminActivityScreen extends StatefulWidget {
  const AdminActivityScreen({super.key});

  @override
  State<AdminActivityScreen> createState() => _AdminActivityScreenState();
}

class _AdminActivityScreenState extends State<AdminActivityScreen> {
  List<Map<String, dynamic>> _items = [];
  int _page = 1;
  int _totalPages = 1;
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
        'activity',
        query: {'page': _page},
      );
      final rows = response['activity'];
      final pagination = response['pagination'];
      if (mounted) {
        setState(() {
          _items = rows is List
              ? rows
                    .whereType<Map>()
                    .map((row) => Map<String, dynamic>.from(row))
                    .toList()
              : [];
          if (pagination is Map) {
            _totalPages =
                int.tryParse(pagination['total_pages'].toString()) ?? 1;
          }
        });
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Admin activity')),
    body: RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          if (_error != null) InlineMessage(message: _error!),
          if (_loading)
            const SizedBox(height: 250, child: LoadingView())
          else if (_items.isEmpty)
            const SizedBox(
              height: 280,
              child: EmptyView(
                title: 'No activity recorded',
                message: 'Administrator actions will appear here.',
                icon: Icons.history,
              ),
            )
          else
            for (final item in _items)
              Card(
                margin: const EdgeInsets.only(bottom: 9),
                child: ListTile(
                  leading: const Icon(
                    Icons.manage_history,
                    color: AppTheme.green,
                  ),
                  title: Text(item['action']?.toString() ?? 'Activity'),
                  subtitle: Text(
                    '${item['full_name'] ?? 'System'} · ${item['details'] ?? ''}\n${readableDate(item['created_at'])}',
                  ),
                  isThreeLine: true,
                ),
              ),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              IconButton(
                onPressed: _page <= 1
                    ? null
                    : () {
                        setState(() => _page--);
                        _load();
                      },
                icon: const Icon(Icons.chevron_left),
              ),
              Text('Page $_page of $_totalPages'),
              IconButton(
                onPressed: _page >= _totalPages
                    ? null
                    : () {
                        setState(() => _page++);
                        _load();
                      },
                icon: const Icon(Icons.chevron_right),
              ),
            ],
          ),
        ],
      ),
    ),
  );
}

class UserManagementScreen extends StatefulWidget {
  const UserManagementScreen({super.key});

  @override
  State<UserManagementScreen> createState() => _UserManagementScreenState();
}

class _UserManagementScreenState extends State<UserManagementScreen> {
  List<Map<String, dynamic>> _users = [];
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
      final response = await context.read<AuthController>().api.get('users');
      final rows = response['users'];
      if (mounted) {
        setState(
          () => _users = rows is List
              ? rows
                    .whereType<Map>()
                    .map((row) => Map<String, dynamic>.from(row))
                    .toList()
              : [],
        );
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggle(Map<String, dynamic> user) async {
    final active =
        user['is_active'] == true || user['is_active']?.toString() == 't';
    try {
      await context.read<AuthController>().api.post(
        'users',
        query: {'id': user['id']},
        data: {'role': user['role'], 'is_active': !active},
      );
      _load();
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Manage users')),
    body: RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          const Text('Account access and assigned roles.'),
          const SizedBox(height: 14),
          if (_error != null) InlineMessage(message: _error!),
          if (_loading)
            const SizedBox(height: 250, child: LoadingView())
          else
            for (final user in _users)
              Card(
                margin: const EdgeInsets.only(bottom: 9),
                child: ListTile(
                  title: Text(user['full_name']?.toString() ?? 'User'),
                  subtitle: Text(
                    '${user['email'] ?? ''} · ${user['role'] ?? 'adopter'}',
                  ),
                  trailing: IconButton(
                    tooltip:
                        user['is_active'] == true ||
                            user['is_active']?.toString() == 't'
                        ? 'Deactivate account'
                        : 'Activate account',
                    onPressed: () => _toggle(user),
                    icon: Icon(
                      user['is_active'] == true ||
                              user['is_active']?.toString() == 't'
                          ? Icons.toggle_on
                          : Icons.toggle_off,
                      color: AppTheme.green,
                      size: 32,
                    ),
                  ),
                ),
              ),
        ],
      ),
    ),
  );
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
