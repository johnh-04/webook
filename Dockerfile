# WeBook su Railway: PHP 8.3 + Apache, serve sia l'app sia l'API
FROM php:8.3-apache
RUN docker-php-ext-install pdo_mysql \
 && a2enmod headers \
 && sed -ri 's/AllowOverride None/AllowOverride All/g' /etc/apache2/apache2.conf
COPY . /var/www/html/
RUN rm -rf /var/www/html/qr /var/www/html/Dockerfile /var/www/html/README.md
# Railway decide la porta con la variabile PORT
CMD sed -i "s/Listen 80/Listen ${PORT:-80}/" /etc/apache2/ports.conf \
 && sed -i "s/:80>/:${PORT:-80}>/" /etc/apache2/sites-available/000-default.conf \
 && apache2-foreground
