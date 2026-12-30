// Die Demo-Designs der eigenstaendigen Programmseite, je eines in designs/<name>/:
//   page.css        die Seite (Pflicht); blendet die Teile aus, die das Design nicht zeigt (data-part im Geruest)
//   components.css  Gestaltung innerhalb der Bausteine (wahlweise, hier "components: true")
//   design.js       eigenes Verhalten (wahlweise, hier "script: true"), siehe designs/karten/design.js
// Neues Design: ein Verzeichnis kopieren, anpassen und hier eine Zeile ergaenzen.
// Weitere Angaben: title = Name im Umschalter, keepTop = auf /programm/... nicht zum Kalender rollen.
// Das erste Design ist die Vorgabe.
window.calcmsDesignList = [
    { name: 'karten', title: 'Karten', components: true, script: true, keepTop: true },
    { name: 'klar', title: 'Klar' },
    { name: 'btx', title: 'BTX', components: true, script: true, keepTop: true },
];
