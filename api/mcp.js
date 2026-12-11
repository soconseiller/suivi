// Branchement aux IA (serveur MCP, sans état) : relaie les outils vers le programme Google d'Elec Habitat.
// Fonctionne avec Claude (connecteur personnalisé), ChatGPT (mode développeur) et Gemini (Connected Apps › custom app).
// Le lien secret (?k=...) identifie un administrateur ; le programme vérifie tout à chaque appel.
const fs = require('fs');
const path = require('path');

function adresseProgramme() {
  try {
    const txt = fs.readFileSync(path.join(process.cwd(), 'config.js'), 'utf8');
    const m = /API_URL:\s*'([^']+)'/.exec(txt);
    if (m) return m[1];
  } catch (e) { /* on utilise l'adresse de secours ci-dessous */ }
  return 'https://script.google.com/macros/s/AKfycbxUH5ZBS3N7DuaTIZdSKS-6Aok_V3AcLEwqGHuEzcHqud6S9Tt_Wxf2zOz2z6LYLrZM/exec';
}

const STATUTS = ['a_traiter', 'planifie', 'fait', 'refuse'];
const ETAPES = ['devis_a_faire', 'devis_envoye', 'commande', 'materiel', 'planifie', 'en_cours', 'termine', 'facture', 'refuse', 'ignore'];

const OUTILS = [
  { name: 'situation', title: 'Point de situation',
    description: "Point de situation de l'entreprise : nombre de dossiers par étape, devis à relancer, chantiers en cours avec leur avancement, nombre de SAV à traiter.",
    inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  { name: 'chercher_dossiers', title: 'Chercher des dossiers',
    description: "Cherche des dossiers (devis, commandes, chantiers) par mot (client, chantier, commune, n° de devis ou de commande) et/ou par étape. Renvoie au plus 25 dossiers avec leur identifiant.",
    inputSchema: { type: 'object', properties: { texte: { type: 'string', description: 'Mot à chercher' }, etape: { type: 'string', enum: ETAPES } } },
    annotations: { readOnlyHint: true } },
  { name: 'lire_dossier', title: 'Lire un dossier',
    description: "Détail d'un dossier : dates, avancement, derniers messages, derniers événements, SAV liés. Utiliser l'identifiant donné par chercher_dossiers.",
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }, annotations: { readOnlyHint: true } },
  { name: 'lister_sav', title: 'Lister les SAV',
    description: 'Liste des demandes SAV avec leur statut, leur urgence et les heures passées.',
    inputSchema: { type: 'object', properties: { statut: { type: 'string', enum: STATUTS } } }, annotations: { readOnlyHint: true } },
  { name: 'noter_avancement', title: "Noter l'avancement d'un chantier",
    description: "Met à jour le pourcentage d'avancement d'un chantier (0 à 100). Modifie les données de l'appli.",
    inputSchema: { type: 'object', properties: { dossierId: { type: 'string' }, pct: { type: 'integer', minimum: 0, maximum: 100 } }, required: ['dossierId', 'pct'] },
    annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'changer_etape', title: "Changer l'étape d'un dossier",
    description: "Change l'étape (le statut) d'un dossier : devis_a_faire, devis_envoye, commande (matériel à commander), materiel (matériel commandé), planifie, en_cours, termine (à facturer), facture, refuse, ignore. Modifie les données de l'appli.",
    inputSchema: { type: 'object', properties: { dossierId: { type: 'string' }, etape: { type: 'string', enum: ['devis_a_faire', 'devis_envoye', 'commande', 'materiel', 'planifie', 'en_cours', 'termine', 'facture', 'refuse', 'ignore'] }, note: { type: 'string' } }, required: ['dossierId', 'etape'] },
    annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'ajouter_note', title: 'Ajouter un compte rendu au dossier',
    description: "Enregistre un texte (compte rendu de chantier ou de rendez-vous) dans les messages du dossier. Les personnes du dossier peuvent être notifiées.",
    inputSchema: { type: 'object', properties: { dossierId: { type: 'string' }, texte: { type: 'string' } }, required: ['dossierId', 'texte'] },
    annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'modifier_sav', title: 'Modifier une demande SAV',
    description: "Modifie une demande SAV existante : statut (a_traiter, planifie, fait = terminé, refuse), urgence, garantie (oui = sous garantie, non = facturable), facturation (a_facturer / facture), responsable, date d'intervention prévue (AAAA-MM-JJ), note, description, coordonnées du client, dossier rattaché. Utiliser l'identifiant donné par lister_sav.",
    inputSchema: { type: 'object', properties: { savId: { type: 'string' }, statut: { type: 'string', enum: STATUTS }, urgence: { type: 'string', enum: ['bloquant', 'genant', 'cosmetique'] },
      garantie: { type: 'string', enum: ['oui', 'non', ''] }, datePrevue: { type: 'string' }, noteFin: { type: 'string' }, description: { type: 'string' },
      facturation: { type: 'string', enum: ['a_facturer', 'facture', ''], description: 'a_facturer = à facturer, facture = facturé, vide = rien à facturer' },
      responsable: { type: 'string', description: "Nom ou adresse mail d'une personne de l'équipe" }, dossierId: { type: 'string', description: 'Rattacher la demande à ce dossier' },
      clientNom: { type: 'string' }, clientTel: { type: 'string' }, clientAdresse: { type: 'string' } }, required: ['savId'] },
    annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'supprimer_sav', title: 'Supprimer une demande SAV',
    description: "Supprime définitivement une demande SAV, avec ses heures, son matériel et ses photos. Irréversible : à ne faire que sur demande claire.",
    inputSchema: { type: 'object', properties: { savId: { type: 'string' } }, required: ['savId'] },
    annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: 'ajouter_heures_sav', title: 'Ajouter des heures à un SAV',
    description: "Ajoute des heures passées sur une demande SAV (de 0,25 à 24 h par ligne).",
    inputSchema: { type: 'object', properties: { savId: { type: 'string' }, heures: { type: 'number' }, libelle: { type: 'string' }, date: { type: 'string', description: 'AAAA-MM-JJ, sinon aujourd\'hui' } }, required: ['savId', 'heures'] },
    annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'ajouter_materiel_sav', title: 'Ajouter du matériel à un SAV',
    description: "Note du matériel utilisé sur une demande SAV (désignation, quantité, montant en euros facultatif).",
    inputSchema: { type: 'object', properties: { savId: { type: 'string' }, libelle: { type: 'string' }, quantite: { type: 'string' }, montant: { type: 'number' } }, required: ['savId', 'libelle'] },
    annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'lire_donnees', title: 'Lire les données de l\'appli',
    description: "Lit n'importe quelle table de l'appli : Dossiers, Commandes, Factures, Commentaires (messages), Documents, Interventions (planning), Historique, Pointages (journées), Conges, Utilisateurs, Mails (modèles), Reglages, Sav, SavLignes, TravauxSupp, ResteAFaire, Journal (mails envoyés). Filtres : id, dossierId, texte (mots), champ + valeur, limite. La table « actions » donne la liste de tout ce que faire_action sait faire, avec les champs de chaque action : la lire avant une action inconnue.",
    inputSchema: { type: 'object', properties: { table: { type: 'string' }, id: { type: 'string' }, dossierId: { type: 'string' }, texte: { type: 'string' }, champ: { type: 'string' }, valeur: { type: 'string' }, limite: { type: 'integer' } }, required: ['table'] },
    annotations: { readOnlyHint: true } },
  { name: 'faire_action', title: 'Faire une action dans l\'appli',
    description: "Fait une action de l'appli au nom de l'administrateur, comme s'il cliquait : créer ou modifier un dossier, changer d'étape (action « etape »), réponse du client, planifier, commandes, matériel, SAV, reste à faire, factures, équipe, journées, absences, réglages, utilisateurs, modèles de mails, envoyer un mail (« envoyerMail »)… Les champs de chaque action sont dans lire_donnees, table « actions ». Les suppressions ne se font pas ici, mais dans l'appli.",
    inputSchema: { type: 'object', properties: { action: { type: 'string' }, donnees: { type: 'object' } }, required: ['action', 'donnees'] },
    annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'creer_dossier', title: 'Créer un dossier ou un chantier',
    description: "Crée un nouveau dossier client. Vérifier d'abord avec chercher_dossiers qu'il n'existe pas déjà. Par défaut il arrive dans « Devis à faire ». Avec numDevis : « Devis envoyé ». Avec devisValide = true : directement chantier au stade « Devis validé » (mail au bureau).",
    inputSchema: { type: 'object', properties: { clientNom: { type: 'string' }, chantier: { type: 'string' }, lieu: { type: 'string' }, notes: { type: 'string' }, dateRdv: { type: 'string', description: 'AAAA-MM-JJ' }, numDevis: { type: 'string' }, devisValide: { type: 'boolean' }, numCommande: { type: 'string' }, heuresPrevues: { type: 'number' } }, required: ['clientNom'] },
    annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'creer_sav', title: 'Créer une demande SAV',
    description: "Crée une demande SAV. Donner le dossier s'il est connu, sinon le nom du client. Prévient les administrateurs par mail.",
    inputSchema: { type: 'object', properties: { dossierId: { type: 'string' }, clientNom: { type: 'string' }, description: { type: 'string' }, urgence: { type: 'string', enum: ['bloquant', 'genant', 'cosmetique'] } }, required: ['description'] },
    annotations: { readOnlyHint: false, destructiveHint: false } }
];

async function appelerProgramme(jeton, outil, args) {
  const rep = await fetch(adresseProgramme(), {
    method: 'POST', redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'mcpAppel', mcpToken: jeton, outil: outil, args: args || {} })
  });
  const texte = await rep.text();
  let out;
  try { out = JSON.parse(texte); } catch (e) { throw new Error('Le programme Google ne répond pas correctement.'); }
  if (!out.ok) throw new Error(out.error || 'Erreur');
  return out.data;
}

async function traiter(msg, jeton) {
  const id = msg.id;
  const ok = (result) => ({ jsonrpc: '2.0', id: id, result: result });
  const ko = (code, message) => ({ jsonrpc: '2.0', id: id, error: { code: code, message: message } });
  switch (msg.method) {
    case 'initialize':
      return ok({
        protocolVersion: (msg.params && msg.params.protocolVersion) || '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'elec-habitat', title: 'Elec Habitat – suivi des chantiers', version: '1.0.0' },
        instructions: "Outils de l'appli de suivi des chantiers d'Elec Habitat (électricité). Tu as accès à toutes les données (lire_donnees) et tu peux tout faire sauf supprimer : creer_dossier pour un nouveau dossier ou chantier, faire_action pour toutes les autres actions (la table « actions » de lire_donnees donne la liste et les champs). Cherche d'abord le dossier (chercher_dossiers) avant toute modification, et demande lequel si plusieurs conviennent."
      });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: OUTILS });
    case 'tools/call': {
      const p = msg.params || {};
      if (!OUTILS.some((o) => o.name === p.name)) return ko(-32602, 'Outil inconnu : ' + p.name);
      try {
        const data = await appelerProgramme(jeton, p.name, p.arguments);
        const erreur = data && data.erreur;
        return ok({ content: [{ type: 'text', text: JSON.stringify(data) }], isError: !!erreur });
      } catch (e) {
        return ok({ content: [{ type: 'text', text: String(e.message || e) }], isError: true });
      }
    }
    default:
      if (id === undefined || String(msg.method || '').indexOf('notifications/') === 0) return null;
      return ko(-32601, 'Méthode inconnue');
  }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type, mcp-protocol-version, mcp-session-id, authorization');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    return res.status(204).end();
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'POST seulement' }); }
  const jeton = String((req.query && req.query.k) || '');
  if (jeton.length < 32) return res.status(401).json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Lien de connexion manquant ou incomplet.' } });
  let corps = req.body;
  if (typeof corps === 'string') { try { corps = JSON.parse(corps); } catch (e) { corps = null; } }
  if (!corps) return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON non valide' } });
  const lot = Array.isArray(corps);
  const reponses = (await Promise.all((lot ? corps : [corps]).map((m) => traiter(m, jeton)))).filter(Boolean);
  if (!reponses.length) return res.status(202).end();
  return res.status(200).json(lot ? reponses : reponses[0]);
};
