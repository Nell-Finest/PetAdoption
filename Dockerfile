FROM composer:2 AS dependencies

WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-interaction --no-progress --prefer-dist --optimize-autoloader

FROM php:8.3-apache

RUN apt-get update \
    && apt-get install -y --no-install-recommends libonig-dev libpq-dev postgresql-client \
    && docker-php-ext-install mbstring pdo_pgsql \
    && a2enmod headers \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /var/www/html
COPY . .
COPY --from=dependencies /app/vendor ./vendor
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint

RUN printf 'upload_max_filesize=2M\npost_max_size=24M\n' > /usr/local/etc/php/conf.d/uploads.ini \
    && printf '<Directory /var/www/html/uploads>\n    Options -Indexes\n    AllowOverride None\n    <FilesMatch "\\.(php|phtml|php3|phar|cgi|pl|asp|aspx)$">\n        Require all denied\n    </FilesMatch>\n</Directory>\n' > /etc/apache2/conf-available/uploads-protection.conf \
    && a2enconf uploads-protection \
    && mkdir -p /var/www/html/uploads/pets /tmp/pet-adoption-private-documents \
    && chown -R www-data:www-data /var/www/html/uploads /tmp/pet-adoption-private-documents \
    && chmod 750 /tmp/pet-adoption-private-documents \
    && chmod +x /usr/local/bin/docker-entrypoint

EXPOSE 10000
ENTRYPOINT ["docker-entrypoint"]
