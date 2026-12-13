/* flatpickr: spanische Sprache (wie flatpickr-de.js) */
(function () {
  if (typeof window === "undefined" || !window.flatpickr) return;
  window.flatpickr.l10ns.es = {
      weekdays: {
          shorthand: ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"],
          longhand: ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"],
      },
      months: {
          shorthand: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
          longhand: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
      },
      firstDayOfWeek: 1,
      ordinal: function () { return "º"; },
      rangeSeparator: " a ",
      weekAbbreviation: "Sem",
      scrollTitle: "Desplazar para cambiar",
      toggleTitle: "Clic para alternar",
      time_24hr: true,
  };
})();
