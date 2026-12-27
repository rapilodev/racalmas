Content-type:application/json; charset=UTF-8;
Access-Control-Allow-Origin: *

[
<TMPL_LOOP name=projects><TMPL_LOOP name=series_names>{"id":"<TMPL_VAR series_name escape=IJSON>", "label":"<TMPL_VAR series_name escape=IJSON>", "value":"<TMPL_VAR series_name escape=IJSON>"} <TMPL_UNLESS last>,</TMPL_UNLESS>
</TMPL_LOOP></TMPL_LOOP>
]
