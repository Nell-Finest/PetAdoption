import 'package:material_ui/material_ui.dart';

import '../core/app_theme.dart';
import '../core/api_client.dart';

class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.compact = false});

  final bool compact;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(
        width: compact ? 38 : 52,
        height: compact ? 38 : 52,
        decoration: BoxDecoration(
          color: AppTheme.green,
          borderRadius: BorderRadius.circular(compact ? 12 : 17),
        ),
        child: Icon(
          Icons.favorite_rounded,
          color: Colors.white,
          size: compact ? 21 : 29,
        ),
      ),
      const SizedBox(width: 11),
      Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Happy Tails',
            style: TextStyle(
              color: AppTheme.ink,
              fontSize: compact ? 16 : 21,
              fontWeight: FontWeight.w800,
            ),
          ),
          if (!compact)
            const Text(
              'Pet Adoption System',
              style: TextStyle(color: Colors.black54, fontSize: 12),
            ),
        ],
      ),
    ],
  );
}

class InlineMessage extends StatelessWidget {
  const InlineMessage({
    super.key,
    required this.message,
    this.isError = true,
    this.actionLabel,
    this.onAction,
  });

  final String message;
  final bool isError;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => Container(
    width: double.infinity,
    margin: const EdgeInsets.only(bottom: 14),
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(
      color: isError ? const Color(0xFFFFF0ED) : const Color(0xFFEAF4EC),
      borderRadius: BorderRadius.circular(13),
      border: Border.all(
        color: isError ? const Color(0xFFE8B7AD) : const Color(0xFFB8D5BD),
      ),
    ),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(
          isError ? Icons.error_outline : Icons.check_circle_outline,
          size: 19,
          color: isError ? const Color(0xFF9B4031) : AppTheme.green,
        ),
        const SizedBox(width: 9),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                message,
                style: TextStyle(
                  color: isError ? const Color(0xFF7F3025) : AppTheme.greenDark,
                  height: 1.35,
                ),
              ),
              if (actionLabel != null && onAction != null)
                TextButton(
                  onPressed: onAction,
                  style: TextButton.styleFrom(
                    padding: const EdgeInsets.only(top: 5),
                    minimumSize: Size.zero,
                  ),
                  child: Text(actionLabel!),
                ),
            ],
          ),
        ),
      ],
    ),
  );
}

class LoadingView extends StatelessWidget {
  const LoadingView({super.key, this.label = 'Loading...'});

  final String label;

  @override
  Widget build(BuildContext context) => Center(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const CircularProgressIndicator(),
        const SizedBox(height: 14),
        Text(label, style: const TextStyle(color: Colors.black54)),
      ],
    ),
  );
}

class EmptyView extends StatelessWidget {
  const EmptyView({
    super.key,
    required this.title,
    required this.message,
    this.icon = Icons.pets_outlined,
  });

  final String title;
  final String message;
  final IconData icon;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(28),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 42, color: AppTheme.green),
          const SizedBox(height: 14),
          Text(title, style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 7),
          Text(
            message,
            textAlign: TextAlign.center,
            style: const TextStyle(color: Colors.black54, height: 1.4),
          ),
        ],
      ),
    ),
  );
}

String displayError(Object error) => error is ApiException
    ? error.message
    : 'Something went wrong. Please try again.';
