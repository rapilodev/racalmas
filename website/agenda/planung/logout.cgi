#!/usr/bin/perl

use strict;
use warnings;

# Abmelden (docs/planung-api.md): Die Sitzung beendet authAction=logout (auth::logout); diese Adresse bleibt
# fuer Lesezeichen und alte Links und leitet nur dorthin um.
print "Status: 302 Found\nLocation: my-overview.cgi?authAction=logout\n\n";
