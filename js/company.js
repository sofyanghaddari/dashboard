// Bedrijfsgegevens per administratie. Taxi, Olijf en Adab zijn samen één
// onderneming: zelfde KvK, zelfde btw-nummer, één aangifte.

// ─── ADMINISTRATIES ──────────────────────────────────────────────────────────
export const ADMINS = {
  taxi: {
    id:          'taxi',
    icon:        'taxi',
    label:       'Taxi',
    naam:        'Woosh-Amsterdam',
    adres:       'Jephtastraat 28',
    postcode:    '1055JV Amsterdam',
    btw:         'NL003042226B35',
    kvk:         '77755170',
    iban:        'NL67INGB0660701413',
    bic:         'INGBNL2A',
    termijn:     30,
    prefix:      'WOOSH',
    defaultVat:  9,
    defaultDesc: 'Vervoersdienst',
    tagline:     'Taxivervoer Amsterdam',
    logoGlyph:   'taxi',
  },
  olijfolie: {
    id:          'olijfolie',
    icon:        'leaf',
    label:       'Olijf',
    naam:        'Sofyan Ghaddari',
    adres:       'Jephtastraat 28',
    postcode:    '1055JV Amsterdam',
    btw:         'NL003042226B35',
    kvk:         '77755170',
    iban:        'NL67INGB0660701413',
    bic:         'INGBNL2A',
    termijn:     14,
    prefix:      'OLIE',
    defaultVat:  21,
    defaultDesc: 'Levering olijfolie',
    tagline:     'Premium olijfolie',
    logoGlyph:   'leaf',
  },
  adab: {
    id:          'adab',
    icon:        'ball',
    label:       'Adab',
    naam:        'Woosh-Amsterdam',
    adres:       'Jephtastraat 28',
    postcode:    '1055JV Amsterdam',
    btw:         'NL003042226B35',
    kvk:         '77755170',
    iban:        'NL67INGB0660701413',
    bic:         'INGBNL2A',
    termijn:     14,
    prefix:      'ADAB',
    defaultVat:  0,
    defaultDesc: 'TSO (tussenschoolse opvang) IBS Elif Zaandam',
    tagline:     'Sportactiviteiten basisonderwijs',
    logoGlyph:   'ball',
    accent:      [31, 122, 99],   // sportief diepgroen i.p.v. taupe
    lessons:     true,            // factuur = één regel: omschrijving + uren × tarief
  },
};

// Btw-vrijstellingstekst die op een 0%-factuur moet staan (wettelijk verplicht)
export const VAT_NOTES = {
  art11:     'Btw vrijgesteld op grond van artikel 11 Wet op de omzetbelasting 1968.',
  kor:       'Vrijgesteld van btw op grond van de kleineondernemersregeling (KOR).',
  onderwijs: 'Btw vrijgesteld op grond van art. 11 lid 1 sub o Wet OB 1968 (onderwijs).',
  verlegd:   'Btw verlegd.',
};
