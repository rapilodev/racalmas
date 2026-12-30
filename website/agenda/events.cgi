#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';
use params();
use config();
use events();

binmode STDOUT, ":encoding(UTF-8)";
my $r = shift;
my ($params, $error) = params::get($r);
if ($0 =~ /events.*?\.cgi$/) {
    my $config = config::getFromScriptLocation();
    $params->{template}             = '' unless defined $params->{template};
    $params->{exclude_locations}    = 1;
    $params->{exclude_projects}     = 1;
    $params->{ro}                   = 1;

    my $checked;
    if (params::or_bad_request(sub { $checked = events::check_params($config, $params) })) {
        my $request = {
            url    => $ENV{QUERY_STRING},
            params => {
                original => $params,
                checked  => $checked,
            },
        };
        print events::get_cached_or_render($config, $request);
    }
}

1;
