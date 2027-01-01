# setup database

Edit the file "init.sql" and change the passwords of the three user accounts (calcms_admin, calcms_write and calcms_read).
We use different accounts for different purposes.

## run init script with root permissions

    mysql -u root -p < ./install/init.sql

## if using plesk, use

    mysql -u admin mysql -p`cat /etc/psa/.psa.shadow` < ./install/init.sql

## import database content

    mysql -u calcms_admin -p calcms < ./install/create.sql

We use different  for different purposes.
Do not forget to use your own passwords!

## socket connection issues

If you use a local database connection and see the error message
"could not connect to database: Can't connect to local MySQL server through socket"
the user "www-data" cannot connect to socket due to missing permissions to the socket
file /var/run/mysqld/mysqld.sock. You can either change the directory/file permissions
or use host "127.0.0.1" in bind-address at /etc/mysql/* for client and server and
additionally as hostname in config.cgi.

## Apache HTTP Server Setup

### install mod_perl

install apache2

    apt install apache2

enable prefork mode

    a2dismod mpm_event
    a2enmod mpm_prefork
    /etc/init.d/apache2 restart

install apache2 rewrite

    apt-get install libapache2-rewrite
    a2enmod rewrite

install mod_perl2

    apt install libapache2-mod-perl2 libapache2-reload-perl libapache2-request-perl
    a2enmod perl

### Apache Configuration

Copy Virtual host configuration apache2-sites/calcms.conf to /etc/conf/apache2/sites-enabled/.

* setup domain
* setup database connection
* setup directories

### install required perl modules

There are debian packages for most required perl modules.
You can install CPAN packages, if you cannot use debian packages.
For example there is no debian package for Image::Magick::Square, so you can install it by "cpan Image::Magick::Square".

apt-get install <deb-package>

#### install debian packages

    mariadb-server
    build-essential
    libicu-dev              # to build Time::ToHash
    pkg-config              # to build Time::ToHash
    imagemagick
    libapreq2-3
    libapache2-request-perl
    libapache-dbi-perl
    libauthen-sasl-perl
    libauthen-passphrase-blowfish-perl
    libcrypt-blowfish-perl
    libcgi-pm-perl
    libcgi-session-perl
    libcgi-simple-perl
    libconfig-general-perl
    libdatetime-timezone-perl
    libdbi-perl
    libdbd-mysql-perl
    libemail-address-xs-perl
    libemail-mime-perl
    libemail-sender-perl
    libencode-perl
    libtime-moment-perl
    libjson-perl
    libjson-xs-perl
    libhtml-formattext-withlinks-andtables-perl
    libhtml-parser-perl
    libhtml-template-perl
    libhtml-template-compiled-perl
    libmime-tools-perl
    libsession-token-perl
    libtext-markdown-discount-perl
    libtext-unidecode
    libtext-wikicreole-perl
    liburi-escape-xs-perl
    libnet-ldap-perl        # only for login via LDAP
    libio-socket-ssl-perl   # only for login via LDAP and encrypted SMTP
    perlmagick
    sox
    libsox-fmt-all

#### Install CPAN packages

    cpan <perl-package>

    Apache2::Reload
    Apache2::Request
    Apache2::Upload
    Apache::DBI
    Authen::Passphrase
    Authen::Passphrase::BlowfishCrypt
    CGI
    CGI::Carp
    CGI::Cookie
    CGI::Session
    CGI::Simple
    Config::General
    Data::Dumper
    DBD::mysql
    DBI
    Digest::MD5
    Email::Address::XS
    Email::MIME
    Email::Sender
    Encode::Locale
    HTML::Entities
    HTML::FormatText
    HTML::Parse
    HTML::Template::Compiled
    HTML::Template::Compiled::Plugin::XMLEscape
    Image::Magick
    Image::Magick::Square
    JSON
    JSON::XS
    ModPerl::Util
    Session::Token
    Text::Diff::FormatedHtml
    Text::Markdown::Discount
    Text::WikiCreole
    Time::Moment
    URI::Escape

DateTime and DateTime::TimeZone are not used by calcms itself (lib/calcms/time.pm uses Time::Moment and
Time::ToHash); only the comparison script test/test.pl needs them.

#### Build Time::ToHash

Time::ToHash (used by lib/calcms/time.pm for time zones and event date formatting) is an XS module based on ICU in
libdatetime-hash-perl/. calcms needs version 1.300 or later. Build and install it, then restart Apache. When updating
an older installation, do this before copying the new calcms code: without it Apache does not start.

    cd libdatetime-hash-perl
    perl Makefile.PL && make && make test
    sudo make install

#### Configuration

Copy the configuration from website/config/config.cgi.off to website/config/config.cgi.
Setup the domain and database connection.

Now you can open the web gui at http://<localhost>/programm/

To edit your radio programm open http://<localhost>/agenda/planung/
ccAdmin
shug!3Lu

#### Sending e-mails via SMTP

calcms sends e-mails for password requests, changed addresses, event notifications and new comments.
Add this section to `config.cgi` (inside `<config>`):

    <smtp>
        # 1 = use this section (default), 0 = off
        enabled                 1

        # one or more servers (comma separated, the first one that answers is used)
        host                    smtp.example.org
        # default: 25, with ssl 465, with starttls 587
        port                    587

        # 0 = not encrypted (default), starttls, ssl = encrypted from the start,
        # maybestarttls = STARTTLS only if the server offers it
        ssl                     starttls

        # login, leave out for servers without authentication
        sasl_username           noreply@example.org
        sasl_password           secret
        # restrict the login method, default: chosen from what the server offers
        # sasl_mechanism        PLAIN

        # sender address used towards the server (return path for bounces), default: the From address
        # envelope_from         noreply@example.org

        # certificate check: 1 = yes (default), 0 = no; ca_file only for your own certificate authority
        # verify                1
        # ca_file               /etc/ssl/certs/my-ca.pem
        # name in the certificate if it differs from host (e.g. if host is an IP address)
        # ssl_hostname          smtp.example.org
        # TLS versions as in IO::Socket::SSL
        # ssl_version           TLSv1_2
        # client certificate
        # cert_file             /etc/ssl/calcms.crt
        # key_file              /etc/ssl/private/calcms.key

        # seconds to wait for the server
        # timeout               30
        # name of this server in HELO
        # helo                  www.example.org
        # local address and port of the connection
        # localaddr             192.0.2.10
        # localport             2525
        # 1 = send even if some of the recipients are rejected
        # allow_partial_success 0
        # 1 = write the conversation to the Apache error log, including the login! Only for short tests.
        # debug                 0
    </smtp>

- Test it with `tools/send-test-mail.pl you@example.org`, `--debug` shows the conversation with the server.
- A server on the same machine: `host 127.0.0.1` and `port 25` are enough.
- `sasl_*` needs `libauthen-sasl-perl`, `ssl` needs `libio-socket-ssl-perl`.
- `PerlSetEnv EMAIL_SENDER_TRANSPORT…` in the Apache configuration can be moved here: the names are the same without
  `EMAIL_SENDER_TRANSPORT_`. If `<smtp>` is active, these variables are ignored; without `<smtp>` they still work.
- Write `#` in a password as `\#`, otherwise it starts a comment.
- Problems are written to the Apache error log with the prefix `smtp:`.

#### Login via LDAP (optional)

calcms can check passwords against an LDAP server or Active Directory instead of its own database.
Only the password check is delegated: accounts, roles and locks are still managed in calcms. An account must exist
in calcms, and its login must match the name in LDAP. Accounts are not created automatically.

Install `libnet-ldap-perl` and `libio-socket-ssl-perl`, add this section to `config.cgi` (inside `<config>`):

    <ldap>
        # 1 = check passwords via LDAP, 0 = off (default)
        enabled             1

        # one or more servers (comma separated, the first one that answers is used)
        url                 ldaps://ldap.example.org

        # accounts that keep their password in calcms (comma separated), for emergencies if LDAP is down
        local_users         ccAdmin

        # variant 1: the name of the user entry is known, {user} is replaced by the login
        user_dn             uid={user},ou=people,dc=example,dc=org
        # Active Directory:
        # user_dn           {user}@example.org

        # variant 2 (if user_dn is not set): search the entry, then check the password
        # base_dn           ou=people,dc=example,dc=org
        # filter            (uid={user})
        # Active Directory: (sAMAccountName={user})
        # restrict to a group: (&(uid={user})(memberOf=cn=radio,ou=groups,dc=example,dc=org))
        # account used for the search, leave out for anonymous search
        # bind_dn           cn=calcms,dc=example,dc=org
        # bind_password     secret

        # certificate check: 1 = yes (default), 0 = no; ca_file only for your own certificate authority
        # verify            1
        # ca_file           /etc/ssl/certs/my-ca.pem

        # encrypt ldap:// connections with STARTTLS: 1 = yes (default), 0 = no (passwords are sent in clear text!)
        # starttls          1

        # seconds to wait for the server
        # timeout           5
    </ldap>

- `#` starts a comment in `config.cgi`, write it as `\#` in `bind_password`.
- List at least one global admin in `local_users`, otherwise nobody can log in while the LDAP server is down.
- Accounts checked via LDAP cannot change or reset their password in calcms.
- Locking an account in LDAP prevents new logins; running sessions end after their timeout. To stop a user
  immediately, lock the account in calcms.
- Problems (server not reachable, wrong certificate, wrong configuration) are written to the Apache error log
  with the prefix `ldap:`. The login form only says that the login server is unavailable.

# inject calcms into your website

calcms uses a copy of your web page as a template to have the same layout as your web site.
To update calcms content create a cronjob to run tools/update_page.sh

you may have to update the paths inside update_page.sh

# how-to

## update time zones

    mysql_tzinfo_to_sql /usr/share/zoneinfo | mysql -u root mysql -p

if using plesk, use

    mysql_tzinfo_to_sql /usr/share/zoneinfo | mysql -u admin mysql -p`cat /etc/psa/.psa.shadow`

## convert descriptions from Creole to Markdown

Backup first, then preview and convert. The script can be run repeatedly.

    mysqldump <database> calcms_series calcms_events > before-markdown.sql
    perl tools/convert-to-markdown.pl --diff | less
    perl tools/convert-to-markdown.pl --write

## create database schema deltas for updates

    cat  calcmsOld.sql | mysql -u root calcmsOld
    cat  calcmsNew.sql | mysql -u root calcmsNew
    mysqldiff --force --changes-for=server2 --difftype=sql calcmsOld:calcmsNew > migrate.sql
    # make sure lines with "modified_at" contain "ON UPDATE CURRENT_TIMESTAMP"
    # for example: `modified_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    cat migrate | mysql -u root calcms

## reset the default admin account run

    update calcms_users set pass='$2a$08$oLiwMC1vYD8ZzfjKdpTG3OBFAXbiKslWIe0w005ysdxO0kE/A/12G', salt='oLiwMC1vYD8ZzfjKdpTG3O' where name='ccAdmin';

## Image::Magick::Square

If installation of Image::Magick::Square fails, you probably need to install a recent version of Image::Magick.

## Audio-Pool (optional)

Audio files can be copied to the server (e.g. with rsync) and then be chosen on the audio page of a broadcast.
Each series has its own folder `<pool>/<project>-<id>/<studio>-<id>/<series>-<id>/`, e.g.
`pool/Radio-Morgenrot-1/Hauptstudio-1/Buchstabensuppe-10/` (no spaces or special characters). Folders keep their
name when a project, studio or series is renamed, so configured rsync targets stay valid. The pool is the directory `pool`
next to `local_audio_recordings_dir`; set `local_audio_pool_dir` in `<locations>` to change it, or set it to an
empty value to switch the feature off.

* Pool and recordings must be on the same file system (chosen files are hard linked).
* Folders are created when the audio page is opened; for all existing series run
  `tools/create-audio-pool-dirs.pl <config.cgi>` as the web server user.
* The web server needs read and write access to the copied files, e.g.
  `rsync -a --chmod=Dg+rwx,Fg+rw file.mp3 user@host:<pool>/Radio-Morgenrot-1/Hauptstudio-1/Buchstabensuppe-10/` with `user` in the web server group.
  Do not use `--inplace`: it would change recordings already in use.
* To restrict an SSH key to one series folder use `command="rrsync <folder>",restrict` in `authorized_keys`.
* The pool is not cleaned up automatically. It must not be served by the web server
  (calcms writes a `.htaccess` for Apache into the pool directory).
