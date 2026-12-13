package localization;

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use Try::Tiny;
use Scalar::Util qw(blessed);
use JSON();

use uac();
use user_settings();

our @EXPORT_OK = qw(get getJavascript);

# get localisation
#    file     : po file
#    language : get for selected language
#    user     : get from user settings
#    loc      : add to existing localization, optional
sub get($$) {
    my ($config, $options) = @_;

    #get pot file
    unless (defined $options->{file}) {
        LocalizationError->throw(error=> "missing po file\n");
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

    #get all comma separated po files
    for my $file (split /\,+/, $files) {
        my $po_file = $file =~ /\.po$/ ? $file : "$file.po";
        $loc = read_po_file("$config->{locations}->{admin_pot_dir}/$language/$po_file", $loc);
    }
    return $loc;
}

# Text aus einer po-Tabelle, {0}, {1} … werden durch @args ersetzt; fehlt der Schlüssel, der Schlüssel selbst
sub text($$@) {
    my ($loc, $key, @args) = @_;
    my $text = $loc->{$key} // $key;
    $text =~ s/\{(\d+)\}/$args[$1] \/\/ ''/ge;
    return $text;
}

# po-Datei(en) einer Seite plus all.po in der Sprache des angemeldeten Nutzers
sub for_request($$@) {
    my ($config, $request, @files) = @_;
    return get($config, { user => $request->{user} // $request->{params}->{checked}->{presets}->{user}, file => join(',', @files, 'all.po') });
}

sub read_po_file($$) {
    my ($po_file, $loc) = @_;

    unless (-e $po_file) {
        LocalizationError->throw(error=> "po file $po_file does not exist\n");
        return $loc;
    }
    unless (-r $po_file) {
        LocalizationError->throw(error=> "cannot read po file $po_file\n");
        return $loc;
    }

    my $key = '';
    open my $file, '<:encoding(UTF-8)', $po_file;
    return $loc unless defined $file;
    while (<$file>) {
        my $line = $_;

        if ($line =~ /^msgid\s*\"(.*)\"\s*$/) {
            $key = $1;
            $key =~ s/\'//g;
            $key =~ s/\"//g;
        }
        if ($line =~ /^msgstr\s*\"(.*)\"\s*$/) {
            my $val = $1;
            $val =~ s/\'//g;
            $val =~ s/\"//g;
            $loc->{$key} = $val;
        }
    }
    close $file;
    return $loc;
}

sub getJavascript ($){
    my ($loc) = @_;
    return '<script>var loc=' . JSON->new->encode($loc) . '</script>';
}

1;
