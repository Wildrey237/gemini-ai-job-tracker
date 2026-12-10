#!/usr/bin/env node
/**
 * Aperçu local de l'interface, sans Apps Script.
 *   node tests/ui/apercu.js [dossier_sortie]
 * Assemble src/ui/index.html comme HtmlService (include) + faux serveur (tests/ui/simulation.js)
 * et écrit apercu.html. Ouvrir dans un navigateur, ex. apercu.html?theme=ROSE&sombre=1#/valider
 */
const fs = require("fs");
const path = require("path");

const UI = path.join(__dirname, "..", "..", "src", "ui");
const sortie = process.argv[2] || path.join(__dirname, "sortie");
fs.mkdirSync(sortie, {recursive: true});

let html = fs.readFileSync(path.join(UI, "index.html"), "utf8");
html = html.replace(/<\?!=\s*include\('([^']+)'\);?\s*\?>/g, (m, nom) => fs.readFileSync(path.join(UI, "..", nom + ".html"), "utf8"));
const simulation = fs.readFileSync(path.join(__dirname, "simulation.js"), "utf8");
html = html.replace("<body>", "<body>\n<script>\n" + simulation + "\n</script>");
if (/<\?/.test(html)) throw new Error("Balise de modèle non remplacée dans index.html");
const fichier = path.join(sortie, "apercu.html");
fs.writeFileSync(fichier, html);
console.log(fichier);
