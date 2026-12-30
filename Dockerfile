# Two images from one file: `web` (nginx + built client) and `api` (PHP + Apache).
FROM node:24-alpine AS client
WORKDIR /src
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM nginx:1.28-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/headers.inc /etc/nginx/conf.d/headers.inc
COPY --from=client /src/dist /usr/share/nginx/html

FROM php:8.4-apache AS api
RUN apt-get update \
    && apt-get install -y --no-install-recommends mariadb-client \
    && docker-php-ext-install pdo_mysql \
    && docker-php-ext-enable opcache \
    && a2enmod remoteip \
    && cp "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
COPY docker/php.ini /usr/local/etc/php/conf.d/library.ini
COPY docker/apache.conf /etc/apache2/sites-available/000-default.conf
WORKDIR /srv/app
COPY api/ api/
COPY db/ db/
COPY docker/setup.php docker/scheduler.php docker/reset.php docker/
RUN mkdir -p api/storage/logs api/storage/cache backups \
    && chown -R www-data:www-data api/storage backups
