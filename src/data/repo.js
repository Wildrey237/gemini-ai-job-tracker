/**
 * REPO — accès générique aux onglets du Sheet utilisateur.
 *
 * Règles :
 *  - lecture TOUJOURS par nom d'en-tête, jamais par index de colonne ;
 *  - un onglet est lu une seule fois par exécution (cache mémoire) ;
 *  - les écritures se font par plage (setValues), jamais appendRow en boucle ;
 *  - colonnes "date" = vrais objets Date, colonnes "json" = chaîne JSON dans le Sheet.
 */

/** Cache mémoire des tables lues pendant l'exécution. */
let _jtTables = {};

/** Types des colonnes connues d'un onglet ({nomColonne: type}). */
function typesColonnes_(nomOnglet) {
    const def = JT_ONGLETS[nomOnglet];
    const types = {};
    if (def) def.colonnes.forEach(c => { types[c[0]] = c[1]; });
    return types;
}

/** Feuille d'un onglet du Sheet utilisateur (erreur si absente). */
function feuille_(nomOnglet) {
    const f = sheetUtilisateur_().getSheetByName(nomOnglet);
    if (!f) {
        const err = new Error(`Onglet "${nomOnglet}" introuvable dans ton fichier.`);
        err.code = "ONGLET_ABSENT";
        throw err;
    }
    return f;
}

/** Convertit une valeur de cellule en valeur mémoire selon son type. */
function celluleVersValeur_(v, type) {
    if (type === "json") return jsonSur_(v, v === "" ? null : v);
    if (type === "date") return estDate_(v) ? v : (v === "" ? null : v);
    if (type === "nombre") return v === "" ? null : Number(v);
    return v === null || v === undefined ? "" : v;
}

/** Convertit une valeur mémoire en valeur de cellule selon son type. */
function valeurVersCellule_(v, type) {
    if (v === null || v === undefined) return "";
    if (type === "json") return typeof v === "string" ? v : JSON.stringify(v);
    return v;
}

/**
 * Lit un onglet entier.
 * Renvoie {nom, feuille, entetes, index:{colonne:i}, lignes:[{...objet, _ligne:n}]}
 * _ligne = numéro de ligne dans le Sheet (1 = en-têtes).
 */
function lireTable_(nomOnglet) {
    if (_jtTables[nomOnglet]) return _jtTables[nomOnglet];
    const f = feuille_(nomOnglet);
    const valeurs = f.getDataRange().getValues();
    const entetes = (valeurs[0] || []).map(h => String(h).trim());
    const index = {};
    entetes.forEach((h, i) => { if (h) index[h] = i; });
    const types = typesColonnes_(nomOnglet);
    const lignes = [];
    for (let r = 1; r < valeurs.length; r++) {
        const row = valeurs[r];
        if (row.every(c => c === "" || c === null)) continue;
        const obj = {_ligne: r + 1};
        entetes.forEach((h, i) => {
            if (h) obj[h] = celluleVersValeur_(row[i], types[h]);
        });
        lignes.push(obj);
    }
    const table = {nom: nomOnglet, feuille: f, entetes, index, lignes};
    _jtTables[nomOnglet] = table;
    return table;
}

/** Oublie le cache d'un onglet (ou de tous). */
function invaliderTable_(nomOnglet) {
    if (nomOnglet) delete _jtTables[nomOnglet];
    else _jtTables = {};
}

/** Transforme un objet en ligne de cellules, dans l'ordre des en-têtes réels de l'onglet. */
function objetVersLigne_(table, obj) {
    const types = typesColonnes_(table.nom);
    return table.entetes.map(h => valeurVersCellule_(obj[h], types[h]));
}

/**
 * Ajoute des objets en fin d'onglet, en une seule écriture.
 * Les objets ajoutés reçoivent leur _ligne et rejoignent le cache.
 */
function ajouterObjets_(nomOnglet, objets) {
    if (!objets || objets.length === 0) return [];
    const table = lireTable_(nomOnglet);
    const debut = table.feuille.getLastRow() + 1;
    const lignes = objets.map(o => objetVersLigne_(table, o));
    table.feuille.getRange(debut, 1, lignes.length, table.entetes.length).setValues(lignes);
    invaliderCachesLecture_();
    objets.forEach((o, i) => {
        o._ligne = debut + i;
        table.lignes.push(o);
    });
    return objets;
}

/**
 * Réécrit des objets existants (identifiés par _ligne).
 * Peu de lignes : écriture ligne par ligne. Beaucoup : réécriture du bloc complet.
 */
function majObjets_(nomOnglet, objets) {
    if (!objets || objets.length === 0) return;
    const table = lireTable_(nomOnglet);
    objets.forEach(o => {
        if (!o._ligne) throw new Error(`majObjets_ : objet sans _ligne dans ${nomOnglet}`);
    });
    invaliderCachesLecture_();
    if (objets.length <= 5) {
        objets.forEach(o => {
            table.feuille.getRange(o._ligne, 1, 1, table.entetes.length).setValues([objetVersLigne_(table, o)]);
        });
        return;
    }
    // Réécriture groupée : on relit la plage, on remplace les lignes modifiées, on écrit en une fois.
    const derniere = table.feuille.getLastRow();
    if (derniere < 2) return;
    const plage = table.feuille.getRange(2, 1, derniere - 1, table.entetes.length);
    const valeurs = plage.getValues();
    objets.forEach(o => { valeurs[o._ligne - 2] = objetVersLigne_(table, o); });
    plage.setValues(valeurs);
}

/**
 * Lit seulement quelques colonnes d'un onglet (une plage contiguë de la première à la dernière demandée),
 * sans passer par le cache de lireTable_. Renvoie [{colonne: valeur}].
 * Sert aux compteurs (ex. offres NOUVELLES) sans charger toute la table.
 */
function lireColonnes_(nomOnglet, noms) {
    if (_jtTables[nomOnglet]) {
        return _jtTables[nomOnglet].lignes.map(o => {
            const r = {};
            noms.forEach(n => { r[n] = o[n]; });
            return r;
        });
    }
    const f = feuille_(nomOnglet);
    const derniere = f.getLastRow();
    if (derniere < 2) return [];
    const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const idx = noms.map(n => entetes.indexOf(n));
    const presents = idx.filter(i => i >= 0);
    if (!presents.length) return [];
    const min = Math.min.apply(null, presents);
    const max = Math.max.apply(null, presents);
    const valeurs = f.getRange(2, min + 1, derniere - 1, max - min + 1).getValues();
    return valeurs.filter(r => r.some(c => c !== "" && c !== null)).map(r => {
        const o = {};
        noms.forEach((n, k) => { o[n] = idx[k] >= 0 ? r[idx[k] - min] : ""; });
        return o;
    });
}

/** Trouve un objet par id dans un onglet. */
function trouverParId_(nomOnglet, id) {
    if (!id) return null;
    return lireTable_(nomOnglet).lignes.find(o => o.id === id) || null;
}

/** Retire les champs techniques (_ligne) avant envoi au front. */
function objetPublic_(obj) {
    if (!obj) return null;
    const copie = {};
    Object.keys(obj).forEach(k => {
        if (k.charAt(0) === "_") return;
        const v = obj[k];
        copie[k] = estDate_(v) ? v.toISOString() : v;
    });
    return copie;
}
