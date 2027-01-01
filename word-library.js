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

  // Custom copies have a separate row identity.
  const cardKey = (ix, word, category) => JSON.stringify([ix.key(word), category === customCategory]);

  function combine(local, incoming, ix, categoryEdits = new Set()) {
    const cards = new Map();
    for (const [word, category] of local) {
      const id = ix.key(word);
      const target = category === customCategory ? category : categoryEdits.has(id) ? category : ix.official.get(id)?.[1] ?? category;
      const slot = cardKey(ix, word, target);
      if (!cards.has(slot)) cards.set(slot, [word, target]);
    }
    for (const [word, category] of incoming) {
      const id = ix.key(word);
      const slot = cardKey(ix, word, category);
      if (!cards.has(slot)) cards.set(slot, category === customCategory || categoryEdits.has(id) ? [word, category] : ix.official.get(id) ?? [word, category]);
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
    if (saved.removedOfficial !== undefined && (!Array.isArray(saved.removedOfficial) || !saved.removedOfficial.every(isLabel))) throw Error('Ogiltiga borttagna grundord.');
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
          cards = combine(old.map(w => ix.official.get(ix.key(w)) ?? [w, customCategory]), [], ix);
        }
      }
      write({catalog, cards}, ix);
    });
  }

  // Read the latest local state under the same lock used for edits in other tabs.
  function change(action) {
    return locked(() => {
      refresh();
      const {cards, catalog = state.catalog, ix = index, categoryEdits = state.categoryEdits ?? [], removedOfficial = state.removedOfficial ?? [], result} = action(state, index);
      const active = new Set(cards.map(([word]) => ix.key(word)));
      const retainedEdits = [...new Set(categoryEdits.map(ix.key))].filter(id => active.has(id));
      write({catalog, cards, categoryEdits: retainedEdits, removedOfficial: [...new Set(removedOfficial.map(ix.key))]}, ix);
      return result;
    });
  }

  function exportText() {
    const sorted = [...state.cards].sort(([a], [b]) => a.localeCompare(b, 'sv'));
    // Keep exactly one tab delimiter, even for a word pasted with a tab or backslash.
    return sorted.map(([word, category]) => {
      const field = word.replace(/\\/gu, '\\\\').replace(/\t/gu, '\\t');
      return field + '\t' + category;
    }).join('\r\n');
  }

  function parseText(text) {
    const categorized = text.includes('\t');
    const rows = [];
    for (const [i, line] of text.replace(/^\uFEFF/u, '').split(/\r\n|\n|\r/u).entries()) {
      if (!line.trim() && !line.includes('\t')) continue;
      const fields = line.split('\t');
      const fail = reason => { throw Error(`Rad ${i + 1}: ${reason}`); };
      if (categorized && fields.length !== 2) fail('Förväntade ett ord och en kategori med en tabulator emellan.');
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(line)) fail('Otillåtet kontrolltecken.');
      const field = fields[0].trim();
      if (!field) fail('Ordet saknas.');
      let word = field, category = null;
      if (categorized) {
        word = field.replace(/\\([\\t])/gu, (_, ch) => ch === 't' ? '\t' : '\\');
        category = fields[1].trim().normalize('NFC');
        if (!word.trim() || word !== word.trim()) fail('Ogiltigt ord.');
        if (!category) fail('Kategorin saknas.');
        if (category !== customCategory && !Object.hasOwn(state.catalog.kategorier, category)) {
          fail(`Okänd kategori ”${category}”.`);
        }
      }
      rows.push({word, category, line: i + 1});
    }
    if (!rows.length) throw Error('Filen innehåller inga spelkort.');
    return rows;
  }

  function importText(rows, replace, forceCustom = false) {
    return change((local, ix) => {
      const cards = new Map(replace ? [] : local.cards.map(row => [cardKey(ix, ...row), row]));
      const initialCount = cards.size;
      const categoryEdits = new Set(replace ? [] : local.categoryEdits);
      const removedOfficial = new Set(replace ? [] : (local.removedOfficial ?? []).map(ix.key));
      const seen = new Map();
      for (const {word, category, line} of rows) {
        const id = ix.key(word), official = ix.official.get(id);
        if (category !== null && category !== customCategory && !Object.hasOwn(local.catalog.kategorier, category)) {
          throw Error(`Rad ${line}: okänd kategori ”${category}”.`);
        }
        const target = forceCustom ? customCategory : category ?? official?.[1] ?? customCategory;
        const slot = cardKey(ix, word, target);
        if (seen.has(slot) && seen.get(slot) !== target) {
          throw Error(`Rad ${line}: ”${word}” har två olika ordinarie kategorier i filen.`);
        }
        seen.set(slot, target);
        if (target !== customCategory) removedOfficial.delete(id);
        if (cards.has(slot)) continue;
        cards.set(slot, !forceCustom && category === null && official ? official : [word, target]);
        if (target !== customCategory && target !== official?.[1]) categoryEdits.add(id);
      }
      return {cards: [...cards.values()], categoryEdits: [...categoryEdits], removedOfficial: [...removedOfficial], result: cards.size - initialCount};
    });
  }

  function saveCard(original, name, category) {
    return change((local, ix) => {
      if (!isLabel(name)) throw Error('Skriv ett ord.');
      const id = ix.key(name);
      const was = original ? ix.key(original[0]) : null;
      const row = original && local.cards.find(([word, cat]) => ix.key(word) === was && cat === original[1]);
      if (original && (!row || row[0] !== original[0] || row[1] !== original[1])) {
        throw Error('Ordet har ändrats eller tagits bort. Öppna det igen.');
      }
      if (category !== customCategory && !Object.hasOwn(local.catalog.kategorier, category) && !(row && category === row[1])) {
        throw Error('Välj en kategori.');
      }
      if (local.cards.some(item => item !== row && cardKey(ix, ...item) === cardKey(ix, name, category))) {
        throw Error('Ordet finns redan.');
      }
      const replacement = [name.trim(), category];
      const categoryEdits = new Set(local.categoryEdits);
      if (!row || row[1] !== category || id !== was) categoryEdits.add(id);
      const cards = row ? local.cards.map(item => item === row ? replacement : item) : [...local.cards, replacement];
      const removedOfficial = new Set((local.removedOfficial ?? []).map(ix.key));
      if (category !== customCategory) removedOfficial.delete(id);
      return {cards, categoryEdits: [...categoryEdits], removedOfficial: [...removedOfficial]};
    });
  }

  function remove(word, category) {
    return change((local, ix) => {
      const id = ix.key(word);
      const matches = ([w, cat]) => ix.key(w) === id && (category === undefined || cat === category);
      const removedOfficial = new Set((local.removedOfficial ?? []).map(ix.key));
      if (ix.official.has(id) && local.cards.some(row => matches(row) && row[1] !== customCategory)) removedOfficial.add(id);
      return {cards: local.cards.filter(row => !matches(row)), removedOfficial: [...removedOfficial]};
    });
  }

  function removeMany(targets) {
    return change((local, ix) => {
      const targetKey=(w,c)=>JSON.stringify([ix.key(w),c]);
      const keys = new Set(targets.map(([w,c]) => targetKey(w,c)));
      const removedOfficial = new Set((local.removedOfficial ?? []).map(ix.key));
      for (const [w,c] of local.cards) {
        if(keys.has(targetKey(w,c)) && c!==customCategory && ix.official.has(ix.key(w))) removedOfficial.add(ix.key(w));
      }
      return {cards:local.cards.filter(([w,c])=>!keys.has(targetKey(w,c))),removedOfficial:[...removedOfficial]};
    });
  }

  function clearCustom() {
    return change(local => ({cards: local.cards.filter(([, category]) => category !== customCategory)}));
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
      const removedOfficial = new Set(replace ? [] : (local.removedOfficial ?? []).map(ix.key));
      const official = [...ix.official.values()].filter(([word]) => !removedOfficial.has(ix.key(word)));
      const categoryEdits = new Set(replace ? [] : (local.categoryEdits ?? []).map(ix.key));
      const retired = new Set((catalog.utgangnaOrd ?? []).map(ix.key));
      for (const [id, row] of catalogIndex(local.catalog).official) if (!ix.official.has(ix.key(row[0]))) retired.add(ix.key(row[0]));
      const retained = local.cards.filter(([word, category]) => category === customCategory || (!removedOfficial.has(ix.key(word)) && (!retired.has(ix.key(word)) || ix.official.has(ix.key(word)))));
      const base = replace ? [] : combine(retained, [], ix, categoryEdits);
      const cards = replace ? official : combine(base, official, ix, categoryEdits);
      return {cards, catalog, ix, categoryEdits: [...categoryEdits], removedOfficial: [...removedOfficial], result: {added: cards.length - base.length, total: cards.length, removed: replace ? 0 : local.cards.length - retained.length}};
    });
  }

  function validateBackup(data) {
    if (!isObject(data)) throw Error('Ogiltig säkerhetskopia.');
    const ix = catalogIndex(data.catalog, packagedCategories);
    if (!Array.isArray(data.cards) || data.cards.some(row => !Array.isArray(row) || row.length !== 2 || !row.every(isLabel) || (row[1] !== customCategory && !Object.hasOwn(data.catalog.kategorier,row[1])))) throw Error('Ogiltiga spelkort.');
    if (new Set(data.cards.map(row=>cardKey(ix,...row))).size !== data.cards.length) throw Error('Dubbletter i säkerhetskopian.');
    if (data.categoryEdits !== undefined && (!Array.isArray(data.categoryEdits) || !data.categoryEdits.every(isLabel))) throw Error('Ogiltiga kategoriändringar.');
    if (data.removedOfficial !== undefined && (!Array.isArray(data.removedOfficial) || !data.removedOfficial.every(isLabel))) throw Error('Ogiltiga borttagna grundord.');
    return ix;
  }
  function backup(){refresh();return JSON.parse(JSON.stringify(state));}
  function restoreBackup(data){return locked(()=>{const ix=validateBackup(data);write(data,ix);});}
  return {backup, validateBackup, restoreBackup, load, refresh, normalize, key: word => index.key(word), words: () => state.cards.map(row => row[0]),
    cards: () => state.cards, categories: () => [...new Set([...Object.keys(state.catalog.kategorier), customCategory])],
    exportText, parseText, importText, saveCard, remove, removeMany, clearCustom, update, storageKey};
})();
