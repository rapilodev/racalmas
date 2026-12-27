/* flatpickr: franzoesische Sprache (wie flatpickr-de.js) */
(function () {
  if (typeof window === "undefined" || !window.flatpickr) return;
  window.flatpickr.l10ns.fr = {
      weekdays: {
          shorthand: ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"],
          longhand: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
      },
      months: {
          shorthand: ["janv", "févr", "mars", "avr", "mai", "juin", "juil", "août", "sept", "oct", "nov", "déc"],
          longhand: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
      },
      firstDayOfWeek: 1,
      ordinal: function (nth) { return nth > 1 ? "" : "er"; },
      rangeSeparator: " au ",
      weekAbbreviation: "Sem",
      scrollTitle: "Défiler pour augmenter la valeur",
      toggleTitle: "Cliquer pour basculer",
      time_24hr: true,
  };
})();
