package params;
use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use CGI::Simple();
use JSON ();
use Scalar::Util qw(blessed);
use Apache2::Request();
use Apache2::Upload (); # for $req->upload
use Exception::Class('ParamError');

my $KEEPALIVE;

{
    my $uri;
    sub set_uri($) { ($uri) = @_; }
    sub get_uri()  { return $uri; }
}

{
    my $is_json = 0;
    sub set_json()   { $is_json = 1; }
    sub reset_json() { $is_json = 0; }
    sub is_json()    { return $is_json; }
}

sub get($;$) {
    my ($r, $options) = @_;
    my $MB           = 1000 * 1000;
    my $tmp_dir      = $options->{tmp_dir} // '/var/tmp/';
    my $upload_limit = $options->{upload}->{limit} // 5 * $MB;
    my $status       = undef;
    my $fh           = undef;
    my $params       = {};
    reset_json();
    set_uri(undef);

    # fallback to CGI::Simple if uploads can take more than 64 MB
    if (defined $r && ($upload_limit) < 64 * $MB) {
        # apreq verwirft ab einem rohen Byte (Umlaut aus einer Umschreibregel) alle weiteren Parameter
        my $args = $r->args;
        if (defined $args && $args =~ /[^\x20-\x7e]/) {
            $r->args($args =~ s/([^\x21-\x7e])/sprintf('%%%02X', ord $1)/ger);
        }
        my $req = Apache2::Request->new($r,
            POST_MAX => $upload_limit,
            TEMP_DIR => $tmp_dir
        ) or ParamError->throw(error => "apr error");
        params::set_uri($r->unparsed_uri);
        for my $key ($req->param) {
            $params->{"$key"} = "".$req->param($key);
        }
        if (defined $params->{upload}) {
            my $upload = $req->upload('upload') or ParamError->throw(error => "param 'upload' is not a file");
            $params->{upload} = $upload->filename;
            $fh = $upload->fh or ParamError->throw(error => "no filehandle for upload");
            $KEEPALIVE = [ $req, $upload ];
        }
    } else {
        $CGI::Simple::POST_MAX = $upload_limit;
        $CGI::Simple::DISABLE_UPLOADS = 0;
        my $cgi = CGI::Simple->new;

        params::set_uri($cgi->self_url);
        my $filename = $cgi->param('upload');
        $fh     = $cgi->upload($filename);
        $status = $cgi->cgi_error() || '';
        my %params = $cgi->Vars();
        $params = \%params;
    }

    # JSON-Antwort, auch fuer Fehler und abgelaufene Sitzung (401):
    # Accept: application/json (fetchJson in js/default.js) oder json=1 (Altform, oeffentliche Routen)
    set_json() if ($params->{json} // '') eq '1' || accept_header($r) =~ m{^\s*application/json}i;
    if (defined $status) {
        $status = '' if $status eq 'Success';
        $status = '' if $status eq 'Missing input data';
        ParamError->throw(error => $status) if $status;
    }
    return ($params, $fh);
}

sub accept_header($) {
    my ($r) = @_;
    my $accept = defined $r ? eval { $r->headers_in->{'Accept'} } : undef;
    return $accept // $ENV{HTTP_ACCEPT} // '';
}

# HTTP-Methode der Anfrage in Grossbuchstaben (mod_perl oder CGI)
sub method($) {
    my ($r) = @_;
    my $method = defined $r ? eval { $r->method } : undef;
    return uc($method // $ENV{REQUEST_METHOD} // 'GET');
}

# fuehrt $code aus; bei ungueltigen Parametern (ParamError) Antwort mit Status 400 und falsch als Ergebnis
sub or_bad_request($) {
    my ($code) = @_;
    return 1 if eval { $code->(); 1 };
    my $error = $@;
    # ausserhalb des Webservers (cron) bleibt es beim Abbruch
    die $error unless blessed($error) && $error->isa('ParamError') && $ENV{REQUEST_METHOD};
    my $message = $error->message =~ s/\s+\z//r;
    my ($type, $body) = is_json()
      ? ('application/json', JSON->new->encode({ error => $message }))
      : ('text/plain', $message);
    print "Status: 400\nContent-type: $type; charset=UTF-8\nX-Content-Type-Options: nosniff\n"
      . "Access-Control-Allow-Origin: *\n\n$body\n";
    return 0;
}

#do not delete last line!
1;
