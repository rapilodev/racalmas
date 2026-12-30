#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use params();
use config();
use log();
use calendar();

my $r = shift;

binmode STDOUT, ":encoding(UTF-8)";

if ($0 =~ /cal.*?\.cgi$/) {
    my ($params, $error) = params::get($r);

    my $config = config::getFromScriptLocation();
    my $checked;
    if (params::or_bad_request(sub { $checked = calendar::check_params($config, $params) })) {
        my $request = {
            url    => $ENV{QUERY_STRING},
            params => {
                original => $params,
                checked  => $checked,
            },
        };
        print calendar::get_cached_or_render($config, $request);
    }
}

1;
