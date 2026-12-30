package localization;

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use Try::Tiny;
use Scalar::Util qw(blessed);
use JSON();
use JSON::XS();

use uac();
use user_settings();

our @EXPORT_OK = qw(get getJavascript);

# get localisation
#    file     : name(s) of the text files pot/<language>/<name>.json, comma separated
#    language : get for selected language
#    user     : get from user settings
#    loc      : add to existing localization, optional
sub get($$) {
    my ($config, $options) = @_;

    #get pot file
    unless (defined $options->{file}) {
        LocalizationError->throw(error=> "missing localization file\n");
    }

    my $language = undef;

    #get language from options
    $language = $options->{language} if defined $options->{language};

    #get language from user
    if ((!(defined $language)) && (defined $options->{user})) {
        my $user_settings = user_settings::get($config, { user => $options->{user} });
        $language = $user_settings->{language};
    }
    $language = 'en' unless defined $language;
    $language = 'en' unless grep { $_ eq $language } @user_settings::LANGUAGES;

    my $loc = {};
    $loc = $options->{loc} if defined $options->{loc};

    my $files = $options->{file};
    $files =~ s/[^a-zA-Z\,\_\-\.]//g;

    #get all comma separated files, later ones override
    for my $file (split /\,+/, $files) {
        $file =~ s/\.json$//;
        $loc = read_file("$config->{locations}->{admin_pot_dir}/$language/$file.json", $loc);
    }
    return $loc;
}

# Text aus einer Texttabelle, {0}, {1} … werden durch @args ersetzt; fehlt der Schlüssel, der Schlüssel selbst
sub text($$@) {
    my ($loc, $key, @args) = @_;
    my $text = $loc->{$key} // $key;
    $text =~ s/\{(\d+)\}/$args[$1] \/\/ ''/ge;
    return $text;
}

# Textdatei(en) einer Seite plus all in der Sprache des angemeldeten Nutzers
sub for_request($$@) {
    my ($config, $request, @files) = @_;
    return get($config, { user => $request->{user} // $request->{params}->{checked}->{presets}->{user}, file => join(',', @files, 'all') });
}

# Textdatei (flaches JSON-Objekt Schluessel -> Text, UTF-8) in die Tabelle $loc einlesen
sub read_file($$) {
    my ($path, $loc) = @_;

    LocalizationError->throw(error=> "localization file $path does not exist\n") unless -e $path;
    open my $handle, '<:raw', $path
        or LocalizationError->throw(error=> "cannot read localization file $path\n");
    my $content = do { local $/; <$handle> };
    close $handle;

    my $texts = eval { JSON::XS->new->utf8->decode($content) };
    LocalizationError->throw(error=> "invalid localization file $path: " . ($@ || "not an object\n"))
        unless ref $texts eq 'HASH';
    @{$loc}{ keys %$texts } = values %$texts;
    return $loc;
}

sub getJavascript ($){
    my ($loc) = @_;
    return '<script>var loc=' . JSON->new->encode($loc) . '</script>';
}

1;
