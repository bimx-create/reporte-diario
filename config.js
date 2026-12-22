window.REPORTE_CONFIG = {
  horarioEnvio: "07:00",
  zonaHoraria: "America/Mexico_City",
  metaMensualSanare: 4000000,
  sedes: [
    "Morelia",
    "Toluca",
    "Narvarte",
    "Tijuana",
    "Santa Fe",
    "Polanco"
  ],
  kams: [
    {
      nombre: "ANAYELY TAPIA",
      ubicacion: "CDMX / Narvarte",
      activo: true,
      aliases: ["ANAYELI", "ANAYELI TAPIA", "ANAYELY", "ANAYELY TAPIA"]
    },
    {
      nombre: "CLAUDIA",
      ubicacion: "CDMX / Polanco",
      activo: true,
      aliases: ["CLAUDIA", "MARICARMEN", "MARICARMEN CASTILLO", "MARICARMEN CASTILLO PEREZ"]
    },
    {
      nombre: "DAVID SANTIAGO",
      ubicacion: "CDMX / Santa Fe",
      activo: true,
      aliases: ["DAVID", "DAVID SANTIAGO"]
    },
    {
      nombre: "DR. ALAIN RAMÍREZ",
      ubicacion: "Toluca",
      activo: true,
      aliases: ["ALAIN", "ALAIN RAMIREZ", "DR ALAIN", "DR. ALAIN", "DR. ALAIN RAMÍREZ", "DR. ALAIN RAMIREZ"]
    },
    {
      nombre: "LIZETE GUADALUPE",
      ubicacion: "Morelia",
      activo: true,
      aliases: ["LIZETE", "LIZETE GUADALUPE", "LIZETH", "LIZETH GUADALUPE", "LIZETTE", "LIZETTE GUADALUPE", "LIZETTE GUADALUPE MARTINEZ SANCHEZ"]
    },
    {
      nombre: "IMELDA",
      ubicacion: "Santa Fe",
      activo: true,
      aliases: ["IMELDA", "JAIMMELDA", "IMELDA RUIZ ZARAGOZA"]
    },
    {
      nombre: "ALICIA SILVIA",
      ubicacion: "Por confirmar con Dr. Lee",
      activo: false,
      nota: "Pendiente confirmar con Dr. Lee si registra ventas",
      aliases: ["ALICIA", "ALICIA SILVIA", "SILVIA"]
    }
  ],
  fuentes: {
    supabase: {
      url: "https://xchyapnrjsrdldmbndby.supabase.co",
      anonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhjaHlhcG5yanNyZGxkbWJuZGJ5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM2MTQzMTEsImV4cCI6MjA5OTE5MDMxMX0.bQx88plhx5DVuPuH0ReJkGXhd9_7S4coaYdVszutmS4",
      tabla: "cotizaciones"
    },
    firebase: {
      nomadProjectId: "cotizador-nomad",
      sanareProjectId: "sanare-cotizador",
      cotizador30ProjectId: "cotizador-30"
    }
  }
};
