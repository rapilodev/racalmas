package user_sessions;

use strict;
use warnings;
no warnings 'redefine';
use Session::Token();

use time;
use Exception::Class('SessionError');

# access user name by session id

# table:   calcms_user_sessions
# columns: id,
# user,
# as_user (Rollenwechsel, sonst NULL),
# timeout,
# pid,
# start (timestamp),
# end (timestamp),

our @EXPORT_OK = qw(get_columns get insert update delete);

sub get_columns($) {
    my ($config) = @_;

    my $dbh = db::connect($config);
    return db::get_columns_hash($dbh, 'calcms_user_sessions');
}

#map schedule id to id
sub get($$) {
    my ($config, $condition) = @_;

    my $dbh = db::connect($config);

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{id}) && ($condition->{id} ne '')) {
        push @conditions,  'id=?';
        push @bind_values, $condition->{id};
    }

    if ((defined $condition->{user}) && ($condition->{user} ne '')) {
        push @conditions,  'user=?';
        push @bind_values, $condition->{user};
    }

    if ((defined $condition->{session_id}) && ($condition->{session_id} ne ''))
    {
        push @conditions,  'session_id=?';
        push @bind_values, $condition->{session_id};
    }

    if ((defined $condition->{start}) && ($condition->{start} ne '')) {
        push @conditions,  'start>?';
        push @bind_values, $condition->{start};
    }

    my $conditions = '';
    $conditions = " where " . join(" and ", @conditions) if @conditions;

    my $query = qq{
        select *
        from   calcms_user_sessions
        $conditions
        order  by start
    };

    my $entries = db::get($dbh, $query, \@bind_values);
    return $entries;
}

# insert entry and return database id
sub insert ($$) {
    my ($config, $entry) = @_;

    for ('user', 'timeout') {
        ParamError->throw(error=>"user_sessions:insert: $_") unless defined $entry->{$_}
    };

    $entry->{session_id} //= Session::Token->new->get;
    $entry->{pid}        = $$;
    $entry->{expires_at} = time::time_to_datetime(time() + $entry->{timeout});
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    return db::insert($dbh, 'calcms_user_sessions', $entry);
}

# start session and return generated session id
sub start($$) {
    my ($config, $entry) = @_;

    for ('user', 'timeout') {
        ParamError->throw(error=>"user_sessions:start $_") unless defined $entry->{$_}
    };

    my $id = insert(
        $config,
        {
            user    => $entry->{user},
            timeout => $entry->{timeout},
        }
    );
    return undef unless defined $id;

    my $sessions = get($config, { id => $id });
    return undef unless defined $sessions;

    my $session = $sessions->[0];
    return undef unless defined $session;

    return $session->{session_id};
}

# Sitzung verlaengern, hoechstens einmal je Minute (kurze Sitzungen: je Zehntel der Dauer): Eine Seite mit vielen
# Bildern schreibt sonst fuer jedes Bild dieselbe Zeile. js/default.js (Session.touch) rechnet mit demselben Abzug.
# Geschrieben werden nur die eigenen Spalten: eine gleichzeitige Anfrage darf as_user (Rollenwechsel) und end
# (Abmelden) nicht mit alten Werten ueberschreiben.
sub keep_alive ($$) {
    my ($config, $entry) = @_;

    SessionError->throw unless defined $entry;

    my $now   = time();
    my $slack = $entry->{timeout} / 10;
    $slack = 60 if $slack > 60;
    return if $entry->{expires_at} gt time::time_to_datetime($now + $entry->{timeout} - $slack);

    $entry->{pid}        = $$;
    $entry->{expires_at} = time::time_to_datetime($now + $entry->{timeout});
    return update($config, { map { $_ => $entry->{$_} } qw(session_id pid expires_at) });
}

# get session by session id and expand session if valid
sub check($$) {
    my ($config, $entry) = @_;

    SessionError->throw if !defined $entry or !defined $entry->{session_id};
    my $entries = get($config, {session_id => $entry->{session_id}});
    SessionError->throw unless defined $entries;

    $entry = $entries->[0];
    SessionError->throw unless defined $entry;

    my $now = time::time_to_datetime time();
    SessionError->throw unless defined $entry->{expires_at};
    SessionError->throw unless defined $entry->{user};

    SessionError->throw if $entry->{expires_at} le $now;
    SessionError->throw if $entry->{end} && $entry->{end} le $now;

    keep_alive($config, $entry);
    return $entry;
}

# Rollenwechsel: Konto, als das der angemeldete Nutzer arbeitet (undef = eigenes Konto)
sub set_as_user ($$$) {
    my ($config, $session_id, $as_user) = @_;
    SessionError->throw unless defined $session_id;
    return update($config, { session_id => $session_id, as_user => $as_user });
}

# stop session
sub stop ($$) {
    my ($config, $entry) = @_;

    SessionError->throw unless defined $entry;

    my $entries = get($config, { session_id => $entry->{session_id} });
    SessionError->throw unless defined $entries;

    $entry = $entries->[0];
    SessionError->throw unless defined $entry;

    $entry->{end} = time::time_to_datetime(time());

    my $dbh = db::connect($config);
    return update($config, $entry);
}

#schedule id to id
sub update ($$) {
    my ($config, $entry) = @_;

    SessionError->throw unless defined $entry->{session_id};

    local $config->{access}->{write} = 1;
    my $dbh         = db::connect($config);
    my @keys        = sort keys %$entry;
    my $values      = join ",", map {$_ . '=?'} @keys;
    my @bind_values = map {$entry->{$_}} @keys;
    push @bind_values, $entry->{session_id};

    my $query = qq{
        update calcms_user_sessions
        set    $values
        where  session_id=?
    };
    return db::put($dbh, $query, \@bind_values);
}

#map schedule id to id
sub delete($$) {
    my ($config, $entry) = @_;

    SessionError->throw unless defined $entry->{session_id};

    my $dbh = db::connect($config);
    my $query = qq{
        delete
        from calcms_user_sessions
        where session_id=?
    };
    my $bind_values = [ $entry->{session_id} ];
    return db::put($dbh, $query, $bind_values);
}

#do not delete last line!
1;
