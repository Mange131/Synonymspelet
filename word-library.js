const WordLibrary = (() => {
  const storageKey = 'synonymspelet.wordLibrary.v1';
  const customCategory = 'Egna ord';
  const source = 'https://raw.githubusercontent.com/Mange131/Synonymspelet/refs/heads/main/ordlistor/kategoriserad.json';
  const normalize = s => s.trim().normalize('NFC').replace(/\s+/gu, ' ').toLocaleLowerCase('sv');
  // Older TXT exports used CSV quoting for Loket's name.
  const identity = s => normalize(s).replace(/^"(.*)"$/u, '$1').replace(/""|[”“]/gu, '"');
  const formerSpellings = [
    ['Aplsinjuice', 'Apelsinjuice'], ['Cleopatra', 'Kleopatra'], ['Galapagos', 'Galápagos'],
    ['Gin o Tonic', 'Gin och tonic'], ['Gustav Wasa', 'Gustav Vasa'], ['John F Kennedy', 'John F. Kennedy'],
    ['Johnny Walker', 'Johnnie Walker'], ['Jokkmoks Jokke', 'Jokkmokks-Jokke'], ['J R Ewing', 'J.R. Ewing'],
    ['King-Kong', 'King Kong'], ['Lisa Marklund', 'Liza Marklund'], ['MP3 spelare', 'MP3-spelare'],
    ['Nils Karlsson Pyssling', 'Nils Karlsson-Pyssling'], ['Premier Leauge', 'Premier League'],
    ['Princessan Victoria', 'Prinsessan Victoria'], ['Refaat el Sayed', 'Refaat El-Sayed'],
    ['Skoda Octavia', 'Škoda Octavia']
  ];
  let state, index, packagedCategories;
  const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const isLabel = x => typeof x === 'string' && x.trim().length > 0 && !/[\r\n]/u.test(x);

  function catalogIndex(catalog, required = []) {
    if (!isObject(catalog) || !isObject(catalog.kategorier)) throw Error('Ogiltig ordlista.');
    const entries = Object.entries(catalog.kategorier);
    if (!entries.length || required.some(name => !Object.hasOwn(catalog.kategorier, name))) {
      throw Error('Ordlistan saknar kategorier.');
    }
    const official = new Map(), aliases = new Map();
    for (const [category, words] of entries) {
      if (!isLabel(category) || !Array.isArray(words) || !words.length) throw Error('Ogiltig kategori.');
      for (const word of words) {
        if (!isLabel(word) || official.has(identity(word))) throw Error('Tomt eller dubblerat spelkort.');
        official.set(identity(word), [word.trim(), category]);
      }
    }
    const forms = catalog.alternativaFormer ?? {};
    if (!isObject(forms)) throw Error('Ogiltiga alternativa namn.');
    for (const [alias, target] of Object.entries(forms)) {
      if (!isLabel(alias) || !isLabel(target) || !official.has(identity(target)) || official.has(identity(alias))) {
        throw Error('Ogiltigt alternativt namn.');
      }
      aliases.set(identity(alias), identity(target));
    }
    for (const [alias, target] of formerSpellings) {
      if (official.has(identity(target)) && !official.has(identity(alias)) && !aliases.has(identity(alias))) {
        aliases.set(identity(alias), identity(target));
      }
    }
    const key = word => aliases.get(identity(word)) ?? identity(word);
    return {official, key};
  }

  function combine(local, incoming, ix) {
    const cards = new Map();
    for (const [word, category] of local) {
      const id = ix.key(word);
      if (!cards.has(id)) cards.set(id, [word, ix.official.get(id)?.[1] ?? category]);
    }
    for (const [word, category] of incoming) {
      const id = ix.key(word);
      if (!cards.has(id)) cards.set(id, ix.official.get(id) ?? [word, category]);
    }
    return [...cards.values()];
  }

  function setCurrent(next, ix) {
    state = next;
    index = ix;
  }

  function write(next, ix) {
    // All list contents, category assignments and aliases change in one storage write.
    localStorage.setItem(storageKey, JSON.stringify(next));
    setCurrent(next, ix);
  }

  function refresh() {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return false;
    const saved = JSON.parse(raw);
    const ix = catalogIndex(saved.catalog, packagedCategories);
    if (!Array.isArray(saved.cards) || saved.cards.some(row =>
      !Array.isArray(row) || row.length !== 2 || !row.every(isLabel))) throw Error('Ogiltig lokal ordlista.');
    setCurrent(saved, ix);
    return true;
  }

  function locked(action) {
    return navigator.locks ? navigator.locks.request(storageKey, action) : Promise.resolve().then(action);
  }

  async function load() {
    // Start from persisted data even when the network is unavailable.
    if (refresh()) {
      packagedCategories = Object.keys(state.catalog.kategorier);
      return;
    }
    const res = await fetch('ordlistor/kategoriserad.json');
    if (!res.ok) throw Error('Grundordlistan kunde inte läsas.');
    const catalog = await res.json();
    const ix = catalogIndex(catalog);
    packagedCategories = Object.keys(catalog.kategorier);
    await locked(() => {
      if (refresh()) return;
      const official = [...ix.official.values()];
      let cards = official;
      const raw = localStorage.getItem('words');
      if (raw !== null) {
        const old = JSON.parse(raw);
        if (!Array.isArray(old) || old.some(w => !isLabel(w))) throw Error('Ogiltig äldre ordlista.');
        // Upgrade the old stock deck. A locally edited/imported deck belongs to the player
        // until they explicitly choose to merge or replace it in Settings.
        const baseline = new Set(ORIGINAL.map(normalize));
        const retained = new Set(old.map(normalize));
        if (retained.size !== baseline.size || [...retained].some(id => !baseline.has(id))) {
          cards = combine(old.map(w => [w, customCategory]), [], ix);
        }
      }
      write({catalog, cards}, ix);
    });
  }

  // Read the latest local state under the same lock used for edits in other tabs.
  function change(action) {
    return locked(() => {
      refresh();
      const {cards, catalog = state.catalog, ix = index, result} = action(state, index);
      write({catalog, cards}, ix);
      return result;
    });
  }

  function importText(items, replace) {
    return change((local, ix) => {
      const known = new Map(local.cards.map(row => [ix.key(row[0]), row]));
      const incoming = items.map(w => known.get(ix.key(w)) ?? [w.trim(), customCategory]);
      const base = replace ? [] : local.cards;
      const cards = combine(base, incoming, ix);
      return {cards, result: cards.length - base.length};
    });
  }

  function edit(original, name) {
    return change((local, ix) => {
      const old = ix.key(original), id = ix.key(name);
      const row = local.cards.find(([word]) => ix.key(word) === old);
      if (!row) throw Error('Ordet finns inte längre.');
      if (old !== id && local.cards.some(([word]) => ix.key(word) === id)) throw Error('Ordet finns redan.');
      const replacement = [name.trim(), ix.official.get(id)?.[1] ?? row[1]];
      return {cards: local.cards.map(item => item === row ? replacement : item)};
    });
  }

  function remove(word) {
    return change((local, ix) => ({cards: local.cards.filter(([w]) => ix.key(w) !== ix.key(word))}));
  }

  async function update(replace) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let catalog;
    try {
      const res = await fetch(source + '?t=' + Date.now(), {cache: 'no-store', signal: controller.signal});
      if (!res.ok) throw Error('Hämtningen misslyckades.');
      catalog = await res.json();
    } finally { clearTimeout(timeout); }
    return change((local) => {
      const ix = catalogIndex(catalog, packagedCategories);
      const official = [...ix.official.values()];
      const base = replace ? [] : combine(local.cards, [], ix);
      const cards = replace ? official : combine(base, official, ix);
      return {cards, catalog, ix, result: {added: cards.length - base.length, total: cards.length}};
    });
  }

  return {load, refresh, normalize, key: word => index.key(word), words: () => state.cards.map(row => row[0]),
    importText, edit, remove, update, storageKey};
})();
