import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import 'core/api_client.dart';
import 'core/app_theme.dart';
import 'core/auth_controller.dart';
import 'screens/account_screens.dart';
import 'screens/admin_screens.dart';
import 'screens/auth_screens.dart';
import 'screens/pet_screens.dart';
import 'widgets/app_widgets.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final api = ApiClient();
  runApp(
    ChangeNotifierProvider(
      create: (_) => AuthController(api)..initialize(),
      child: const HappyTailsApp(),
    ),
  );
}

class HappyTailsApp extends StatelessWidget {
  const HappyTailsApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Happy Tails',
    debugShowCheckedModeBanner: false,
    theme: AppTheme.light,
    home: const AuthGate(),
  );
}

class AuthGate extends StatelessWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context) => Consumer<AuthController>(
    builder: (context, auth, _) {
      if (auth.loading) return const _SplashScreen();
      if (!auth.isAuthenticated) return const SignInScreen();
      return const MainShell();
    },
  );
}

class _SplashScreen extends StatelessWidget {
  const _SplashScreen();

  @override
  Widget build(BuildContext context) => const Scaffold(
    body: Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          BrandMark(),
          SizedBox(height: 24),
          CircularProgressIndicator(),
        ],
      ),
    ),
  );
}

class MainShell extends StatefulWidget {
  const MainShell({super.key});

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final user = context.watch<AuthController>().user ?? const {};
    final role = user['role']?.toString() ?? 'adopter';
    final isAdmin = role == 'admin';
    final isStaff = role == 'staff' || role == 'investigator';

    final destinations = isAdmin
        ? const [
            _Destination('Overview', Icons.insights_outlined),
            _Destination('Applications', Icons.assignment_outlined),
            _Destination('Submissions', Icons.fact_check_outlined),
            _Destination('Alerts', Icons.notifications_none),
            _Destination('Profile', Icons.person_outline),
          ]
        : isStaff
        ? const [
            _Destination('Pets', Icons.pets_outlined),
            _Destination('Applications', Icons.assignment_outlined),
            _Destination('Alerts', Icons.notifications_none),
            _Destination('Profile', Icons.person_outline),
          ]
        : const [
            _Destination('Find pets', Icons.pets_outlined),
            _Destination('Applications', Icons.assignment_outlined),
            _Destination('My pets', Icons.volunteer_activism_outlined),
            _Destination('Alerts', Icons.notifications_none),
            _Destination('Profile', Icons.person_outline),
          ];

    final pages = isAdmin
        ? const [
            AnalyticsScreen(),
            ApplicationQueueScreen(),
            ReviewQueueScreen(),
            NotificationScreen(),
            ProfileScreen(),
          ]
        : isStaff
        ? const [
            PetBrowseScreen(),
            ApplicationQueueScreen(),
            NotificationScreen(),
            ProfileScreen(),
          ]
        : const [
            PetBrowseScreen(),
            MyApplicationsScreen(),
            RehomingScreen(),
            NotificationScreen(),
            ProfileScreen(),
          ];
    final selectedIndex = _index.clamp(0, destinations.length - 1).toInt();

    return Scaffold(
      appBar: AppBar(
        title: const BrandMark(compact: true),
        actions: [
          if (user['full_name'] is String)
            Padding(
              padding: const EdgeInsets.only(right: 15),
              child: Center(
                child: Text(
                  user['full_name'] as String,
                  style: const TextStyle(fontSize: 13, color: Colors.black54),
                ),
              ),
            ),
        ],
      ),
      body: IndexedStack(index: selectedIndex, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: selectedIndex,
        onDestinationSelected: (value) => setState(() => _index = value),
        destinations: [
          for (final item in destinations)
            NavigationDestination(icon: Icon(item.icon), label: item.label),
        ],
      ),
    );
  }
}

class _Destination {
  const _Destination(this.label, this.icon);

  final String label;
  final IconData icon;
}
