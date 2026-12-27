package help_texts;

use strict;
use warnings;
no warnings 'redefine';

# Hilfetexte sind global (fuer alle Projekte und Studios), je Sprache, Tabelle und Spalte.
# table:   calcms_help_texts
# columns: id, lang, table, column, text
# unique:  (lang, table, column)

our @EXPORT_OK = qw(get_columns get save delete);

my @KEY = ('lang', 'table', 'column');

sub get_columns($) {
    my ($config) = @_;
    my $dbh = db::connect($config);
    return db::get_columns_hash($dbh, 'calcms_help_texts');
}

sub get($$) {
    my ($config, $condition) = @_;
    my (@conditions, @bind_values);
    for my $col (@KEY) {
        next unless (defined $condition->{$col}) && ($condition->{$col} ne '');
        push @conditions,  "`calcms_help_texts`.`$col`=?";
        push @bind_values, $condition->{$col};
    }
    my $conditions = @conditions ? ' where ' . join(' and ', @conditions) : '';
    my $dbh = db::connect($config);
    return db::get($dbh, "select * from calcms_help_texts $conditions", \@bind_values);
}

# anlegen oder ersetzen
sub save($$) {
    my ($config, $entry) = @_;
    for my $col (@KEY, 'text') {
        ParamError->throw(error => "help_texts::save: missing $col") unless defined $entry->{$col};
    }
    my $dbh = db::connect($config);
    return db::put($dbh, q{
        insert into calcms_help_texts (`lang`, `table`, `column`, `text`) values (?,?,?,?)
        on duplicate key update `text`=values(`text`)
    }, [ @$entry{@KEY}, $entry->{text} ]);
}

sub delete($$) {
    my ($config, $entry) = @_;
    for my $col (@KEY) {
        ParamError->throw(error => "help_texts::delete: missing $col") unless defined $entry->{$col};
    }
    my $dbh = db::connect($config);
    return db::put($dbh, q{
        delete from calcms_help_texts
        where `lang`=? and `table`=? and `column`=?
    }, [ @$entry{@KEY} ]);
}

#do not delete last line!
1;
