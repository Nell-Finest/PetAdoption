#!/bin/sh
set -eu

: "${DATABASE_URL:?DATABASE_URL is required}"

port="${PORT:-10000}"
case "$port" in
    ''|*[!0-9]*)
        echo "PORT must be a number." >&2
        exit 1
        ;;
esac

sed -i "s/^Listen 80$/Listen ${port}/" /etc/apache2/ports.conf
sed -i "s/<VirtualHost \\*:80>/<VirtualHost *:${port}>/" /etc/apache2/sites-available/000-default.conf

echo "Waiting for PostgreSQL..."
ready=0
attempt=0
while [ "$attempt" -lt 60 ]; do
    if pg_isready --dbname="$DATABASE_URL" >/dev/null 2>&1; then
        ready=1
        break
    fi
    attempt=$((attempt + 1))
    sleep 2
done

if [ "$ready" -ne 1 ]; then
    echo "PostgreSQL did not become ready." >&2
    exit 1
fi

has_users=$(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atqc \
    "SELECT to_regclass('public.users') IS NOT NULL")
if [ "$has_users" = "f" ]; then
    echo "Initializing the empty PostgreSQL database..."
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f /var/www/html/schema.sql
elif [ "$has_users" != "t" ]; then
    echo "Could not determine whether the database schema is initialized." >&2
    exit 1
fi

document_dir="${ADOPTION_DOCUMENT_DIR:-/tmp/pet-adoption-private-documents}"
mkdir -p /var/www/html/uploads/pets "$document_dir"
chown -R www-data:www-data /var/www/html/uploads "$document_dir"
chmod 750 "$document_dir"

exec apache2-foreground
