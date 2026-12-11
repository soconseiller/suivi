/**
 * ELEC HABITAT — SUIVI DES CHANTIERS — programme Google (Apps Script)
 * So Conseiller (version issue de « Suivi affaires »)
 *
 * Ce programme fait tout le travail « en coulisses » :
 *  - il range les données dans un Google Sheets ;
 *  - il lit l'agenda Google et repère les rendez-vous « devis » ;
 *  - il écrit les interventions et les congés dans l'agenda, et remonte les changements faits dans l'agenda ;
 *  - il range les documents et les photos dans Google Drive ;
 *  - il gère les présences, les trajets (zones à vol d'oiseau) et les congés des techniciens ;
 *  - il envoie les mails (et les SMS si un compte Brevo est branché) aux heures choisies.
 *
 * Les écrans (hébergés sur Vercel) lui parlent par le lien de « déploiement web ».
 *
 * ------------------------------------------------------------------
 * À REMPLIR AVANT LA PREMIÈRE INSTALLATION (voir le guide)
 * ------------------------------------------------------------------
 */
const CONFIG = {
  // Identifiant client OAuth créé dans Google Cloud (se termine par .apps.googleusercontent.com)
  CLIENT_ID: '874401973638-i7ua7thfncj4hstbjo7k39rk60p0ie5q.apps.googleusercontent.com',
  // Adresse des écrans sur Vercel, sans / à la fin (ex : https://elec-habitat.vercel.app)
  APP_URL: 'https://suivi-tau.vercel.app'
};

const NOM_APPLI = 'Elec Habitat';
// Numéro de version, affiché en bas du menu de l'appli (pour vérifier que le dernier déploiement est en service)
const VERSION_PROGRAMME = '2026-12-11 n°28';

/* ==================================================================
 * 1. STRUCTURE DES DONNÉES
 * ================================================================== */

const SCHEMA = {
  Dossiers: ['id', 'eventKey', 'dateRdv', 'heureRdv', 'titreRdv', 'lieu', 'descriptionRdv', 'client', 'etape',
    'numDevis', 'dateDevis', 'commentaireDevis', 'delaiRelance', 'prochaineRelance', 'notesRelance',
    'motifRefus', 'commentaireRefus', 'numCommande', 'dateValidation', 'chantier', 'dateDebut', 'dateFin',
    'techniciens', 'avancement', 'dateFinChantier', 'factureFaite', 'dateCloture', 'dossierDrive', 'demo',
    'creeLe', 'majLe', 'pvStatut', 'pvReserves', 'pvDate', 'lat', 'lng', 'distanceKm', 'zone', 'source',
    // Temps du chantier, en heures : prévu au devis, planifié dans l'agenda, passé à ce jour (heures de travail seulement)
    'tempsValeur', 'tempsUnite', 'tempsPrevu', 'tempsPlanifie', 'tempsPasse', 'tempsMaj',
    // Heures déclarées par les techniciens (« Ma journée ») : total, et détail par personne (JSON)
    'tempsDeclare', 'techsDeclares',
    // Reprise Kraaft : identifiant de la conversation Kraaft d'origine
    'kraaft',
    // Nature du rendez-vous de l'agenda : '' (devis), 'facture' (rappel de facture), 'sav' (intervention SAV)
    // (toujours ajouter les nouvelles colonnes à la fin : les en-têtes sont réécrits à chaque mise à jour)
    'nature',
    // Reste à faire validé par l'administrateur ; nom du client qui a signé le PV dans l'appli
    'rafValide', 'rafValideLe', 'rafValidePar', 'pvClient',
    // Gros chantiers réalisés par tranches : groupeId = dossier du devis d'origine ; une ligne par tranche
    'groupeId', 'trancheNum', 'trancheNom', 'trancheMontant', 'trancheDesc', 'trancheDate'],
  // statut : demandee (liste envoyée par un technicien) → commandee (fournisseur et livraison saisis)
  // Travaux supplémentaires demandés depuis le chantier (statut : demande → accepte | refuse) ; photos : liste JSON d'identifiants Drive
  TravauxSupp: ['id', 'dossierId', 'description', 'estimation', 'statut', 'demandePar', 'demandeEmail', 'dateDemande',
    'decisionPar', 'dateDecision', 'motif', 'photos', 'creeLe', 'demo', 'demandeur', 'signature'],
  // Reste à faire en fin de chantier (source : saisie | pv) ; fait = oui quand c'est coché
  ResteAFaire: ['id', 'dossierId', 'libelle', 'source', 'fait', 'faitPar', 'faitLe', 'creePar', 'creeLe', 'demo'],
  Commandes: ['id', 'dossierId', 'statut', 'demande', 'demandePar', 'dateDemande', 'fournisseur', 'dateCommande',
    'dateLivraison', 'commentaire', 'demo', 'creeLe', 'receptionStatut', 'dateReception', 'receptionPar', 'numBL',
    'receptionCommentaire', 'receptionPhoto'],
  Factures: ['id', 'dossierId', 'type', 'pourcentage', 'commentaire', 'dateDemande', 'demandePar', 'faite',
    'dateFaite', 'demo'],
  // Discussion du chantier : texte, photo ou document, visible par toute l'équipe
  // kraaft : identifiant du message ou du fichier Kraaft repris (évite les doublons)
  Commentaires: ['id', 'dossierId', 'date', 'auteur', 'auteurEmail', 'texte', 'photo', 'fichier', 'nomFichier', 'mime', 'demo', 'kraaft'],
  Documents: ['id', 'dossierId', 'type', 'fichier', 'nom', 'mime', 'date', 'auteur', 'demo', 'kraaft', 'element'],
  // techniciens : ceux prévus sur cette période (adresses séparées par des virgules)
  Interventions: ['id', 'dossierId', 'date', 'creneau', 'travaux', 'eventId', 'demo', 'creeLe', 'dateFin', 'creneauFin', 'techniciens'],
  Historique: ['date', 'dossierId', 'qui', 'action', 'note'],
  // docs : dossiers de documents visibles par ce technicien (vide = réglage par défaut, « aucun » = rien)
  // chantiers : « oui » pour un administrateur qui travaille aussi sur les chantiers (il déclare ses heures dans Ma journée)
  Utilisateurs: ['email', 'nom', 'role', 'actif', 'telephone', 'sms', 'docs', 'limiter', 'horaires', 'derogation', 'chantiers'],
  // Présence du jour et lieux d'intervention (lieux : liste JSON), un enregistrement par technicien et par jour
  Pointages: ['id', 'date', 'email', 'statut', 'motif', 'lieux', 'distanceKm', 'zone', 'commentaire', 'saisiPar', 'majLe', 'demo'],
  // statut : demande | accepte | refuse
  Conges: ['id', 'email', 'motif', 'dateDebut', 'creneauDebut', 'dateFin', 'creneauFin', 'commentaire', 'statut',
    'dateDemande', 'decidePar', 'dateDecision', 'reponse', 'eventId', 'demo'],
  // Dernière lecture de la discussion d'un chantier, par personne (pour les messages non lus)
  Lectures: ['email', 'dossierId', 'vuLe'],
  // Téléphones et ordinateurs qui reçoivent les notifications (jeton Firebase), par personne
  Appareils: ['id', 'email', 'jeton', 'appareil', 'creeLe', 'vuLe'],
  // SAV : une demande par ligne ; Lignes = heures passées et matériel utilisé (genre « temps » ou « materiel »)
  Sav: ['id', 'dossierId', 'statut', 'urgence', 'garantie', 'description', 'creePar', 'creeEmail', 'creeLe', 'source',
    'clientNom', 'clientTel', 'clientEmail', 'clientAdresse', 'datePrevue', 'responsable', 'dateFait', 'noteFin', 'majLe', 'demo', 'facturation'],
  SavLignes: ['id', 'savId', 'genre', 'date', 'email', 'qui', 'libelle', 'heures', 'quantite', 'montant', 'creeLe'],
  Reglages: ['cle', 'valeur'],
  // push : comment prévenir — vide ou « oui » = mail + notification, « non » = mail seul, « seule » = notification seule
  Mails: ['cle', 'nom', 'active', 'destinataires', 'delaiJours', 'rythmeJours', 'jours', 'heure', 'objet', 'texte',
    'copieTechniciens', 'sms', 'push'],
  Relances: ['cle', 'dernierEnvoi'],
  Journal: ['date', 'relance', 'dossierId', 'destinataires', 'resultat']
};

/** Types de documents proposés par défaut (modifiables dans les réglages) */
const TYPES_DOCS_DEFAUT = 'plan:Plans,devis:Devis,photo:Photos,technique:Fiches techniques,schema:Schémas électriques,facture:Factures,pv:PV de réception,reserve:Réserves,divers:Divers';

/** Étapes d'un dossier, dans l'ordre */
const ETAPES = {
  devis_a_faire: 'Devis à faire',
  devis_envoye: 'Devis envoyé',
  commande: 'Matériel à commander',
  materiel: 'Matériel commandé',
  planifie: 'Chantier planifié',
  en_cours: 'Chantier en cours',
  termine: 'À facturer',
  facture: 'Facturé',
  refuse: 'Refusé',
  ignore: 'Ignoré'
};

const REGLAGES_DEFAUT = {
  entreprise: 'Elec Habitat',
  // Coordonnées imprimées sur le PV de réception (l'adresse est celle de l'atelier ; à défaut, le point de départ des trajets)
  entrepriseAdresse: '', entrepriseTel: '', entrepriseMail: '', entrepriseSite: '', entrepriseSiret: '',
  // Modules de l'appli : « non » = la partie est coupée (menus, écrans, boutons et mails), les données restent
  mod_materiel: 'oui', mod_pv: 'oui', mod_discussion: 'oui', mod_documents: 'oui', mod_presences: 'oui', mod_conges: 'oui',
  motsCles: 'devis',
  // Rendez-vous « facture » et « SAV » : ils arrivent dans « À facturer » (mots entiers, séparés par une virgule)
  motsFacture: 'facture,factures,facturation',
  motsSav: 'sav',
  // Point de départ des trajets (zones à vol d'oiseau)
  departNom: 'Centre d\'Heugas',
  departAdresse: 'Mairie, 40180 Heugas',
  departLat: '43.6440',
  departLng: '-1.0782',
  // Zones de trajet « nom:km maximum », séparées par des virgules (au-delà de la dernière : grand déplacement)
  zones: '1A:5,1B:10,2:20,3:30,4:40,5:50',
  // Types de documents (cle:Libellé) et ceux que les techniciens peuvent voir
  typesDocs: TYPES_DOCS_DEFAUT,
  docsTech: 'plan,photo,technique,schema,pv,reserve,divers',
  // Congés et absences
  motifsAbsence: 'Congés payés,Absence école,Maladie,Récupération,Sans solde,Autre',
  phraseConges: 'Vous trouverez votre solde de congés payés en vous connectant sur votre compte CI BTP.',
  congesAgenda: 'oui',
  // Jours non travaillés en plus des week-ends et des jours fériés (ponts, fermeture) : dates AAAA-MM-JJ ou périodes AAAA-MM-JJ/AAAA-MM-JJ
  joursNonTravailles: '',
  // Jours travaillés par l'entreprise (0 = dimanche, 1 = lundi … 6 = samedi) : du lundi au jeudi
  joursOuvres: '1,2,3,4',
  // Horaires d'accès : quand c'est « oui », les techniciens n'ouvrent l'appli que pendant leurs horaires de travail
  // (marge en minutes avant et après ; les administrateurs ne sont jamais limités)
  accesHorairesActif: 'non', accesMarge: '30', accesCoupeNotifs: 'oui',
  // SMS (facultatif, compte Brevo)
  smsActif: 'non',
  smsCle: '',
  smsExpediteur: 'ElecHabitat',
  motifsRefus: 'Prix,Délai,Concurrent,Projet abandonné,Autre',
  agendaActif: 'non',
  agendaId: '',
  modeTest: 'oui',
  emailTest: '',
  emailContact: '',
  // Adresse qui reçoit les réponses aux mails de l'appli (vide = le compte qui fait tourner le programme)
  emailReponses: '',
  joursAgendaPasse: '60',
  joursAgendaFutur: '60',
  matinDebut: '08:00',
  matinFin: '12:00',
  apremDebut: '13:30',
  apremFin: '17:30'
};

const JOURS_OUVRES = '1,2,3,4,5';

const MAILS_DEFAUT = [
  ['devis_a_faire', 'Devis à faire', 'oui', '', '2', '3', JOURS_OUVRES, '8',
    'Devis à faire : {client}',
    'Bonjour,\n\nLe devis pour {client} (rendez-vous du {date_rdv}) n\'est pas encore fait.\n\nPensez à l\'indiquer dans l\'appli dès qu\'il est envoyé.'],
  ['relance_client', 'Relance client', 'oui', '', '15', '3', JOURS_OUVRES, '9',
    'Client à relancer : {client} (devis {numero_devis})',
    'Bonjour,\n\nLe devis {numero_devis} envoyé à {client} attend une réponse.\n\nAprès votre appel, indiquez dans l\'appli : report, refusé ou validé.'],
  ['nouvelle_commande', 'Nouvelle commande', 'oui', '', '0', '0', '', '',
    'Nouvelle commande : {client}',
    'Bonjour,\n\nBonne nouvelle : le devis {numero_devis} de {client} est validé.\nNuméro de commande : {numero_commande}.'],
  ['commande_materiel', 'Commander le matériel', 'oui', '', '3', '2', JOURS_OUVRES, '8',
    'Matériel à commander : {client}',
    'Bonjour,\n\nLe devis {numero_devis} de {client} a été validé le {date_validation}.\nLe matériel n\'est pas encore commandé.'],
  ['materiel_demande', 'Matériel demandé par un technicien', 'oui', '', '0', '1', JOURS_OUVRES, '8',
    'Matériel demandé : {chantier}',
    'Bonjour,\n\n{demande_par} a besoin de matériel pour le chantier {chantier} :\n\n{liste_materiel}\n\nIndiquez la commande dans l\'appli dès qu\'elle est passée.', 'non', 'non'],
  ['ts_demande', 'Travaux supplémentaires demandés', 'oui', '', '0', '0', '', '',
    'Travaux supplémentaires : {chantier}',
    'Bonjour,\n\n{demande_par} signale des travaux supplémentaires sur le chantier {chantier} :\n\n{description_ts}\n\nEstimation : {estimation_ts}\n\nAcceptez ou refusez la demande dans l\'appli (fiche du chantier, « Travaux supplémentaires »).', 'non', 'non'],
  ['livraison', 'Livraison à venir', 'oui', '', '1', '0', '1,2,3,4,5,6,7', '7',
    'Livraison {quand} : {chantier}',
    'Bonjour,\n\nLe matériel de {fournisseur} pour le chantier {chantier} doit arriver {quand} ({date_livraison}).'],
  ['reception', 'Réception à valider', 'oui', '', '0', '1', JOURS_OUVRES, '18',
    'Réception à valider : {chantier} ({fournisseur})',
    'Bonjour,\n\nLe matériel de {fournisseur} pour le chantier {chantier} était attendu le {date_livraison}.\nÉtat de la réception : {reception}.\n\nPensez à valider la réception dans l\'appli.'],
  ['reception_nc', 'Réception non conforme', 'oui', '', '0', '0', '', '',
    'Réception non conforme : {chantier} ({fournisseur})',
    'Bonjour,\n\nLa livraison de {fournisseur} pour le chantier {chantier} a été déclarée non conforme par {receptionne_par}.\n\n{commentaire}\n\nLa commande est remise en attente de traitement.'],
  ['pv_reserves', 'PV avec réserves', 'oui', '', '0', '0', '', '',
    'Réserves sur le chantier : {chantier}',
    'Bonjour,\n\nLe client {client} a signé le PV de réception du chantier {chantier} avec des réserves :\n\n{reserves}\n\nLe PV et les photos sont joints à ce mail.', 'oui'],
  ['pv_signe', 'PV de réception signé', 'oui', '', '0', '0', '', '',
    'PV de réception signé : {chantier}',
    'Bonjour,\n\nLe client {client} a signé le PV de réception du chantier {chantier} ({pv}), sur place avec {signe_par}.\n\n{reserves}\n\nLe PV est joint à ce mail.'],
  ['facture_inter', 'Facture intermédiaire', 'oui', '', '0', '2', JOURS_OUVRES, '8',
    'Facture intermédiaire à faire : {chantier} ({pourcentage} %)',
    'Bonjour,\n\nUne facture intermédiaire de {pourcentage} % est demandée pour le chantier {chantier} ({client}).\n\n{commentaire}'],
  ['a_facturer', 'À facturer', 'oui', '', '0', '2', JOURS_OUVRES, '8',
    'Chantier terminé, à facturer : {chantier}',
    'Bonjour,\n\nLe chantier {chantier} ({client}) est terminé.\nLa facture finale reste à faire.'],
  ['recap', 'Récapitulatif', 'oui', '', '0', '7', '1', '8',
    'Récapitulatif Elec Habitat',
    'Bonjour,\n\nVoici tout ce qui reste à faire.'],
  ['avancement', 'Avancement des chantiers', 'oui', '', '0', '7', '5', '17',
    'Avancement des chantiers – {entreprise}',
    'Bonjour,\n\nVoici où en sont les chantiers.'],
  ['presence', 'Rappel présence (techniciens)', 'oui', '', '0', '1', JOURS_OUVRES, '15',
    'Ta journée du {date} : présence et chantier',
    'Bonjour {prenom},\n\nPense à indiquer dans l\'appli si tu étais présent aujourd\'hui et sur quel chantier tu es intervenu.\n\nÇa prend 30 secondes et ça sert au calcul des trajets.', 'non', 'non'],
  ['conge_demande', 'Demande de congé reçue', 'oui', '', '0', '0', '', '',
    'Demande d\'absence : {technicien}',
    'Bonjour,\n\n{technicien} demande une absence ({motif}) {periode}.\n\n{commentaire}\n\nValidez ou refusez la demande dans l\'appli.', 'non', 'non'],
  ['conge_reponse', 'Réponse à une demande de congé', 'oui', '', '0', '0', '', '',
    'Ta demande d\'absence est {decision}',
    'Bonjour {prenom},\n\nTa demande d\'absence ({motif}) {periode} est {decision}.\n\n{reponse}\n\n{phrase_conges}', 'non', 'non'],
  ['sav_nouveau', 'SAV : nouvelle demande', 'oui', '', '0', '0', '', '',
    'SAV {urgence} : {chantier}',
    'Bonjour,\n\n{auteur} a enregistré une demande de SAV pour {chantier} (urgence : {urgence}) :\n\n{message}'],
  ['sav_relance', 'SAV à traiter', 'oui', '', '3', '3', JOURS_OUVRES, '8',
    'SAV pas encore traité : {chantier}',
    'Bonjour,\n\nLa demande de SAV de {chantier} (enregistrée le {date}) n\'est pas encore traitée.\n\n{message}'],
  ['nouveau_message', 'Nouveau message sur un chantier', 'oui', '', '0', '0', '', '',
    'Nouveau message : {chantier}',
    'Bonjour,\n\n{auteur} a écrit sur le chantier {chantier} :\n\n{message}', 'oui', 'non'],
  ['agenda_modifie', 'Intervention modifiée dans l\'agenda', 'oui', '', '0', '0', '', '',
    'Planning modifié dans l\'agenda : {chantier}',
    'Bonjour,\n\nUne intervention du chantier {chantier} a été changée directement dans l\'agenda Google.\n\n{changement}\n\nL\'appli a été mise à jour.', 'non', 'non']
];

/**
 * Modules activables dans les réglages : mails et actions qui en dépendent.
 * Un module coupé n'envoie plus ses mails et refuse ses actions ; les données déjà saisies sont gardées.
 */
const MODULES = {
  materiel: { nom: 'Commande de matériel', mails: ['commande_materiel', 'materiel_demande', 'livraison', 'reception', 'reception_nc'],
    actions: ['ajouterCommande', 'ajouterCommandes', 'modifierCommande', 'demanderMateriel', 'receptionCommande', 'annulerReception'] },
  pv: { nom: 'PV de réception', mails: ['pv_signe', 'pv_reserves'], actions: ['enregistrerPV', 'pvSigne'] },
  discussion: { nom: 'Discussion des chantiers', mails: ['nouveau_message'], actions: ['commentaire'] },
  documents: { nom: 'Documents des chantiers', mails: [], actions: [] },
  presences: { nom: 'Présences et trajets', mails: ['presence'], actions: ['enregistrerPointage', 'trajetsPdf'] },
  conges: { nom: 'Congés et absences', mails: ['conge_demande', 'conge_reponse'], actions: ['demanderConge', 'deciderConge'] },
  sav: { nom: 'SAV', mails: ['sav_nouveau', 'sav_relance'], actions: ['savCreer', 'savModifier', 'savSupprimer', 'savLigne', 'savLigneSupprimer', 'savLien', 'savFichier'] }
};

function moduleActif_(cle, reg) {
  return (reg || lireReglages_())['mod_' + cle] !== 'non';
}

/** Module coupé dont dépend ce mail ou cette action (null si tout est actif) */
function moduleCoupe_(type, cle, reg) {
  reg = reg || lireReglages_();
  const k = Object.keys(MODULES).filter(function (m) { return MODULES[m][type].indexOf(cle) >= 0; })[0];
  return k && !moduleActif_(k, reg) ? k : null;
}

/** Libellés des étapes : sans la commande de matériel, un devis validé attend simplement d'être planifié */
function etapesAffichees_(reg) {
  const e = JSON.parse(JSON.stringify(ETAPES));
  if (!moduleActif_('materiel', reg)) { e.commande = 'Devis validé (à planifier)'; e.materiel = 'Devis validé (à planifier)'; }
  return e;
}

/** Mails envoyés sur le moment (pas d'heure ni de jours d'envoi) */
const MAILS_IMMEDIATS = ['pv_signe', 'ts_demande', 'sav_nouveau', 'nouvelle_commande', 'reception_nc', 'pv_reserves', 'conge_demande', 'conge_reponse', 'agenda_modifie', 'nouveau_message'];

/* ==================================================================
 * 2. INSTALLATION (à lancer une fois depuis l'éditeur)
 * ================================================================== */

/**
 * Crée le Google Sheets, le dossier Drive, les réglages par défaut,
 * et programme le rappel horaire. Peut être relancé sans risque.
 */
function installer() {
  const props = PropertiesService.getScriptProperties();
  const moi = Session.getEffectiveUser().getEmail();

  // Google Sheets
  let ss;
  const ssId = props.getProperty('SHEET_ID');
  if (ssId) {
    ss = SpreadsheetApp.openById(ssId);
  } else {
    ss = SpreadsheetApp.create('Elec Habitat – Données');
    props.setProperty('SHEET_ID', ss.getId());
  }
  Object.keys(SCHEMA).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = SCHEMA[name];
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold')
      .setBackground('#222468').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  });
  const feuille1 = ss.getSheetByName('Feuille 1') || ss.getSheetByName('Sheet1');
  if (feuille1 && ss.getSheets().length > 1) ss.deleteSheet(feuille1);

  // Dossier Drive
  if (!props.getProperty('FOLDER_ID')) {
    const folder = DriveApp.createFolder('Elec Habitat – Fichiers');
    props.setProperty('FOLDER_ID', folder.getId());
  }

  // Réglages par défaut (sans écraser l'existant)
  const reg = lireReglages_();
  Object.keys(REGLAGES_DEFAUT).forEach(function (k) {
    if (reg[k] === undefined) {
      let v = REGLAGES_DEFAUT[k];
      if (k === 'emailTest' || k === 'emailContact') v = moi;
      insert_('Reglages', { cle: k, valeur: v });
    }
  });

  // Mails par défaut
  const mails = all_('Mails');
  MAILS_DEFAUT.forEach(function (m) {
    if (!mails.some(function (x) { return x.cle === m[0]; })) {
      const obj = {};
      SCHEMA.Mails.forEach(function (h, i) { obj[h] = m[i]; });
      insert_('Mails', obj);
    }
  });

  // Premier utilisateur : le compte qui installe
  const users = all_('Utilisateurs');
  if (!users.some(function (u) { return u.email === moi.toLowerCase(); })) {
    insert_('Utilisateurs', { email: moi.toLowerCase(), nom: 'Compte contact', role: 'admin', actif: 'oui' });
  }

  // Point de départ des trajets : coordonnées retrouvées à partir de l'adresse
  try { majDepart_(lireReglages_().departAdresse); } catch (e) { Logger.log('Point de départ : ' + e); }

  // Rappel horaire
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'chaqueHeure') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('chaqueHeure').timeBased().everyHours(1).create();

  PropertiesService.getScriptProperties().setProperty('STRUCT_V', STRUCT_V);
  Logger.log('Installation terminée.');
  Logger.log('Google Sheets : ' + ss.getUrl());
  Logger.log('Dossier Drive : ' + DriveApp.getFolderById(props.getProperty('FOLDER_ID')).getUrl());
}

/** Version de la structure du Google Sheets. À augmenter quand on ajoute des colonnes ou des mails. */
const STRUCT_V = '14';

/**
 * Met à jour le Google Sheets d'une installation existante (nouvelles colonnes, nouveaux mails),
 * sans rien effacer. Ne s'exécute qu'une fois par version.
 */
function miseAJourStructure_() {
  const props = PropertiesService.getScriptProperties();
  const ssId = props.getProperty('SHEET_ID');
  if (!ssId || props.getProperty('STRUCT_V') === STRUCT_V) return;
  const ss = SpreadsheetApp.openById(ssId);
  Object.keys(SCHEMA).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = SCHEMA[name];
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold')
      .setBackground('#222468').setFontColor('#FFFFFF');
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  });
  CACHE_ = {};
  const mails = all_('Mails');
  MAILS_DEFAUT.forEach(function (m) {
    if (!mails.some(function (x) { return x.cle === m[0]; })) {
      const obj = {};
      SCHEMA.Mails.forEach(function (h, i) { obj[h] = m[i]; });
      insert_('Mails', obj);
    }
  });
  // Réglages ajoutés par les mises à jour (horaires des interventions…)
  const regs = lireReglages_();
  Object.keys(REGLAGES_DEFAUT).forEach(function (k) {
    if (regs[k] === undefined && ['emailTest', 'emailContact'].indexOf(k) < 0) insert_('Reglages', { cle: k, valeur: REGLAGES_DEFAUT[k] });
  });
  // Zones : l'ancien réglage par défaut passe aux zones 1A / 1B / 2 / 3 / 4 / 5, et les zones sont recalculées
  if (lireReglages_().zones === '10,20,30,40,50') {
    update_('Reglages', 'cle', 'zones', { valeur: REGLAGES_DEFAUT.zones });
    CACHE_ = {};
    try { recalculerDistances_(); } catch (e) { Logger.log('Zones : ' + e); }
  }
  // Version 12 → 13 : la colonne « nature » avait été insérée avant « kraaft ». Les en-têtes sont remis dans
  // l'ordre ci-dessus ; la colonne « kraaft » retrouve donc ses identifiants Kraaft. Les natures écrites
  // entre-temps (facture / sav) se trouvent dans « kraaft » : on les remet dans « nature ».
  if (props.getProperty('STRUCT_V') === '12') {
    all_('Dossiers').forEach(function (d) {
      if (d.kraaft === 'facture' || d.kraaft === 'sav') update_('Dossiers', 'id', d.id, { nature: d.kraaft, kraaft: '' });
    });
    CACHE_ = {};
  }
  props.setProperty('STRUCT_V', STRUCT_V);
}

/** Vrai si le compte qui fait tourner le programme en est le propriétaire (en cas de doute : vrai) */
function estProprietaire_() {
  try {
    const proprio = DriveApp.getFileById(ScriptApp.getScriptId()).getOwner().getEmail();
    return String(proprio).toLowerCase() === String(Session.getEffectiveUser().getEmail()).toLowerCase();
  } catch (e) {
    return true;
  }
}

/** Lancé automatiquement toutes les heures */
function chaqueHeure() {
  // Après un changement de compte : l'ancien compte (resté éditeur) arrête son propre rappel horaire,
  // pour que les mails ne partent pas en double depuis deux comptes.
  if (!estProprietaire_()) {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'chaqueHeure') ScriptApp.deleteTrigger(t);
    });
    Logger.log('Rappel horaire supprimé : ce compte n\'est plus propriétaire du programme.');
    return;
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    miseAJourStructure_();
    const reg = lireReglages_();
    if (reg.agendaActif === 'oui' && reg.modeTest !== 'oui') {
      try { scannerAgenda_(); } catch (e) { Logger.log('Agenda : ' + e); noterAgenda_(e); }
    }
    // Interventions déplacées ou supprimées directement dans l'agenda
    try { synchroAgenda_(); noterAgenda_(null); } catch (e) { Logger.log('Synchro agenda : ' + e); noterAgenda_(e); }
    try { syncKraaft_(); } catch (e) { Logger.log('Synchro Kraaft : ' + e); }
    try { majTempsChantiers_(); } catch (e) { Logger.log('Temps des chantiers : ' + e); }
    lancerRelances_(new Date());
  } finally {
    lock.releaseLock();
  }
}

/* ==================================================================
 * 3. POINT D'ENTRÉE DES ÉCRANS
 * ================================================================== */

function doGet() {
  return ContentService.createTextOutput(NOM_APPLI + ' : le programme Google répond.');
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    miseAJourStructure_();
    if (req.action === 'mcpAppel') {
      // Connecteur Claude.ai : jeton secret d'un administrateur (voir mcpAppel_)
      out = { ok: true, data: mcpAppel_(req) };
    } else if (String(req.action || '').indexOf('savClient') === 0) {
      // Formulaire ouvert au client (sans connexion) : seulement ces deux actions, avec leurs propres contrôles
      out = { ok: true, data: savPublic_(req.action, req.data || {}) };
    } else {
      const user = verifierUtilisateur_(req.token);
      out = { ok: true, data: router_(req.action, req.data || {}, user) };
    }
  } catch (err) {
    out = { ok: false, error: String(err && err.message ? err.message : err), code: (err && err.code) || '' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function erreur_(message, code) {
  const e = new Error(message);
  e.code = code || '';
  return e;
}

/** Vérifie le jeton Google envoyé par les écrans et retrouve l'utilisateur autorisé */
function verifierUtilisateur_(token) {
  if (!token) throw erreur_('Merci de vous connecter.', 'NON_CONNECTE');
  const cache = CacheService.getScriptCache();
  const key = 'tok_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token)).slice(0, 40);
  let email = cache.get(key);
  if (!email) {
    const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
      { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw erreur_('Session expirée, merci de vous reconnecter.', 'NON_CONNECTE');
    const info = JSON.parse(res.getContentText());
    if (info.aud !== CONFIG.CLIENT_ID) throw erreur_('Connexion non reconnue.', 'NON_CONNECTE');
    if (String(info.email_verified) !== 'true') throw erreur_('Adresse mail non vérifiée.', 'NON_CONNECTE');
    email = String(info.email).toLowerCase();
    cache.put(key, email, 600);
  }
  const user = all_('Utilisateurs').filter(function (u) {
    return u.email === email && u.actif !== 'non';
  })[0];
  if (!user) throw erreur_('L\'adresse ' + email + ' n\'est pas autorisée. Demandez à l\'administrateur de l\'ajouter.', 'ACCES_REFUSE');
  const ferme = accesFerme_(user, new Date());
  if (ferme) throw erreur_(ferme, 'HORS_HORAIRES');
  return user;
}

/* ==================================================================
 * HORAIRES D'ACCÈS
 * ================================================================== */
const NOMS_JOURS_ = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

function hhmm_(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}

/** Horaires d'une personne : { 0..6 : [début, fin] en minutes, ou absent = fermé }. Sans réglage : du lundi au vendredi, aux horaires de l'entreprise. */
function horairesPersonne_(u) {
  const out = {};
  const txt = String((u && u.horaires) || '').trim();
  if (!txt) {
    const c = creneauxTravail_();
    joursOuvres_().forEach(function (j) { out[j] = [c[0][0], c[1][1]]; });
    return out;
  }
  txt.split(';').forEach(function (p) {
    const m = /^([0-6])=(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/.exec(p.trim());
    if (m) out[Number(m[1])] = [minutes_(m[2]), minutes_(m[3])];
  });
  return out;
}

/** Pourquoi ce jour est fermé pour cette personne ('' si rien ne le ferme) */
function motifJourFerme_(email, iso, cache) {
  const an = Number(iso.slice(0, 4));
  if (!cache.feries[an]) cache.feries[an] = joursFeries_(an);
  if (cache.feries[an][iso]) return 'ferie';
  if (cache.fermetures.some(function (p) { return iso >= p[0] && iso <= p[1]; })) return 'fermeture';
  if (estAbsentJour_(email, iso)) return 'conge';
  return '';
}

/** '' si la personne peut ouvrir l'appli maintenant, sinon le message à lui montrer */
function accesFerme_(user, maintenant) {
  if (!user || user.role === 'admin') return '';
  const reg = lireReglages_();
  if (reg.accesHorairesActif !== 'oui' || user.limiter === 'non') return '';
  const iso = jour_(maintenant);
  if (user.derogation === iso) return '';
  const marge = Number(reg.accesMarge || 0) || 0;
  const cache = cacheJours_();
  const horaires = horairesPersonne_(user);
  const heure = minutes_(Utilities.formatDate(maintenant, tz_(), 'HH:mm'));
  const motif = motifJourFerme_(user.email, iso, cache);
  const plage = horaires[ajouterJours_(iso, 0).getDay()];
  if (!motif && plage && heure >= plage[0] - marge && heure <= plage[1] + marge) return '';

  let debut = '';
  if (motif === 'ferie') debut = 'L\'appli est fermée aujourd\'hui (jour férié).';
  else if (motif === 'fermeture') debut = 'L\'appli est fermée aujourd\'hui (jour non travaillé).';
  else if (motif === 'conge') debut = 'L\'appli est fermée aujourd\'hui : vous êtes en congé ou absent(e).';
  else debut = 'L\'appli est fermée en dehors de vos horaires de travail.';
  // Prochaine ouverture
  for (let n = 0; n <= 21; n++) {
    const j = jour_(ajouterJours_(iso, n));
    const p = horaires[ajouterJours_(j, 0).getDay()];
    if (!p || motifJourFerme_(user.email, j, cache)) continue;
    const ouvre = Math.max(0, p[0] - marge);
    if (n === 0 && heure >= p[1] + marge) continue;
    if (n === 0 && heure > ouvre) continue;
    const quand = n === 0 ? 'aujourd\'hui' : n === 1 ? 'demain' : NOMS_JOURS_[ajouterJours_(j, 0).getDay()];
    return debut + ' Elle rouvre ' + quand + ' à ' + hhmm_(ouvre).replace(':', ' h ').replace(/ h 00$/, ' h') + '.';
  }
  return debut;
}

/** Réglages > Horaires d'accès : interrupteur général, marge, et pour chaque personne : limiter ou non, jours et heures */
function enregistrerHoraires_(d) {
  const existants = lireReglages_();
  const regle = function (k, v) {
    if (existants[k] === undefined) insert_('Reglages', { cle: k, valeur: String(v) });
    else update_('Reglages', 'cle', k, { valeur: String(v) });
  };
  regle('accesHorairesActif', d.actif === 'oui' ? 'oui' : 'non');
  const marge = Math.max(0, Math.min(180, Math.round(Number(d.marge) || 0)));
  regle('accesMarge', marge);
  regle('accesCoupeNotifs', d.coupeNotifs === 'non' ? 'non' : 'oui');
  (d.users || []).forEach(function (x) {
    const u = utilisateur_(x.email);
    if (!u || u.role === 'admin') return;
    const jours = [];
    [1, 2, 3, 4, 5, 6, 0].forEach(function (j) {
      const h = x.horaires && x.horaires[j];
      if (!h || !/^\d{1,2}:\d{2}$/.test(h[0]) || !/^\d{1,2}:\d{2}$/.test(h[1])) return;
      if (minutes_(h[1]) <= minutes_(h[0])) throw erreur_('Horaires de ' + (u.nom || u.email) + ' : l\'heure de fin du ' + NOMS_JOURS_[j] + ' doit être après l\'heure de début.');
      jours.push(j + '=' + hhmm_(minutes_(h[0])) + '-' + hhmm_(minutes_(h[1])));
    });
    update_('Utilisateurs', 'email', u.email, { limiter: x.limiter === 'non' ? 'non' : 'oui', horaires: jours.length ? jours.join(';') : 'aucun' });
  });
  CACHE_ = {};
}

/** Ouvre l'accès à une personne pour la journée (ou le referme), sans toucher à ses horaires */
function deroger_(d) {
  const u = utilisateur_(d.email);
  if (!u || u.role === 'admin') throw erreur_('Personne introuvable.');
  update_('Utilisateurs', 'email', u.email, { derogation: d.ouvrir ? jour_(new Date()) : '' });
  CACHE_ = {};
}


/**
 * Ce que chaque rôle peut faire.
 *  - administrateur : tout ;
 *  - technicien : voir les chantiers (sans en créer), noter l'avancement, discuter, déposer des documents et photos,
 *    demander du matériel, réceptionner, PV, fin de chantier, et gérer SES présences, trajets et demandes de congé.
 */
const ACTIONS_TECHNICIEN = ['tsCreer', 'rafAjouter', 'rafCocher', 'rafSupprimer', 'pvSigne', 'savCreer', 'savModifier', 'savLigne', 'savLigneSupprimer', 'avancement', 'commentaire', 'envoyerFichier', 'receptionCommande', 'enregistrerPV',
  'chantierTermine', 'demandeFactureInter', 'demanderMateriel', 'localiserChantier', 'enregistrerPointage',
  'demanderConge', 'annulerConge', 'modifierCommentaire', 'supprimerCommentaire',
  'enregistrerAppareil', 'supprimerAppareil', 'pushTest'];

/** Aiguillage des demandes */
function router_(action, d, user) {
  const lectures = {
    boot: function () { return boot_(user); },
    dossier: function () { return detailDossier_(d.id, user); },
    trajetsPdf: function () { return trajetsPdf_(d, user); },
    chercherAgenda: function () { adminSeul_(user); return chercherAgenda_(d); },
    adresseGps: function () {
      const lat = Number(d.lat), lng = Number(d.lng);
      if (isNaN(lat) || isNaN(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw erreur_('Position invalide.');
      return { adresse: adresseDePosition_(lat, lng) };
    },
    savLien: function () { adminSeul_(user); return { url: savLienClient_(d.dossierId || '') }; },
    assistant: function () { return assistant_(d, user); },
    mcpListe: function () { return mcpListe_(user); }
  };
  const coupe = moduleCoupe_('actions', action);
  if (coupe) throw erreur_('La partie « ' + MODULES[coupe].nom + ' » est désactivée dans les réglages.');
  if (lectures[action]) return lectures[action]();

  const ecritures = {
    scannerAgenda: function () { return { nouveaux: scannerAgenda_() }; },
    synchroAgenda: function () { return { changements: synchroAgenda_() }; },
    dossierDepuisAgenda: function () { return dossierDepuisAgenda_(d, user); },
    modifierDossier: function () { return modifierDossier_(d, user); },
    assistantAppliquer: function () { return assistantAppliquer_(d, user); },
    assistantCle: function () { return assistantCle_(d, user); },
    mcpCreer: function () { return mcpCreer_(d, user); },
    mcpRetirer: function () { return mcpRetirer_(d, user); },
    ignorer: function () { return changerEtape_(d.id, 'ignore', user, 'Rendez-vous ignoré'); },
    devisFait: function () { return devisFait_(d, user); },
    reponseClient: function () { return reponseClient_(d, user); },
    ajouterTranches: function () { return ajouterTranches_(d, user); },
    retirerTranche: function () { return retirerTranche_(d, user); },
    ajouterCommande: function () { return ajouterCommande_(d, user); },
    ajouterCommandes: function () { return ajouterCommandes_(d, user); },
    tsCreer: function () { return tsCreer_(d, user); },
    tsDecider: function () { return tsDecider_(d, user); },
    rafAjouter: function () { return rafAjouter_(d, user); },
    rafCocher: function () { return rafCocher_(d, user); },
    rafSupprimer: function () { return rafSupprimer_(d, user); },
    rafValider: function () { return rafValider_(d, user); },
    pvSigne: function () { return pvSigne_(d, user); },
    modifierCommande: function () { return modifierCommande_(d, user); },
    demanderMateriel: function () { return demanderMateriel_(d, user); },
    envoyerFichier: function () { return envoyerFichier_(d, user); },
    planifier: function () { return planifier_(d, user); },
    avancement: function () { return avancement_(d, user); },
    commentaire: function () { return commentaire_(d, user); },
    demandeFactureInter: function () { return demandeFactureInter_(d, user); },
    chantierTermine: function () { return chantierTermine_(d, user); },
    factureFaite: function () { return factureFaite_(d, user); },
    sansFacture: function () { adminSeul_(user); return sansFacture_(d, user); },
    etapePrecedente: function () { return etapePrecedente_(d, user); },
    creerDossier: function () { return creerDossier_(d, user); },
    supprimerDossier: function () { return supprimerDossier_(d, user); },
    supprimerDossiers: function () { return supprimerDossiers_(d, user); },
    fusionnerDossiers: function () { return fusionnerDossiers_(d, user); },
    supprimerCommande: function () { return supprimerCommande_(d, user); },
    receptionCommande: function () { return receptionCommande_(d, user); },
    enregistrerPV: function () { return enregistrerPV_(d, user); },
    supprimerDocument: function () { return supprimerDocument_(d, user); },
    renommerDocument: function () { return renommerDocument_(d, user); },
    classerDocument: function () { return classerDocument_(d, user); },
    savCreer: function () { return savCreer_(d, user); },
    savModifier: function () { return savModifier_(d, user); },
    savSupprimer: function () { adminSeul_(user); return savSupprimer_(d, user); },
    savLigne: function () { return savLigne_(d, user); },
    savLigneSupprimer: function () { return savLigneSupprimer_(d, user); },
    annulerReception: function () { return annulerReception_(d, user); },
    modifierFacture: function () { return modifierFacture_(d, user); },
    supprimerFacture: function () { return supprimerFacture_(d, user); },
    annulerFacture: function () { return annulerFacture_(d, user); },
    modifierCommentaire: function () { return modifierCommentaire_(d, user); },
    supprimerCommentaire: function () { return supprimerCommentaire_(d, user); },
    localiserChantier: function () { return localiserChantier_(d, user); },
    enregistrerPointage: function () { return enregistrerPointage_(d, user); },
    supprimerPointage: function () { return supprimerPointage_(d, user); },
    demanderConge: function () { return demanderConge_(d, user); },
    deciderConge: function () { return deciderConge_(d, user); },
    annulerConge: function () { return annulerConge_(d, user); },
    enregistrerReglages: function () { return enregistrerReglages_(d); },
    enregistrerMails: function () { return enregistrerMails_(d.mails); },
    enregistrerUtilisateurs: function () { return enregistrerUtilisateurs_(d.users); },
    enregistrerAccesDocs: function () { return enregistrerAccesDocs_(d); },
    importKraaft: function () { adminSeul_(user); return importKraaft_(d, user); },
    kraaftCle: function () { adminSeul_(user); return enregistrerCleKraaft_(d); },
    kraaftExplorer: function () { adminSeul_(user); return explorerKraaft_(); },
    kraaftConversations: function () { adminSeul_(user); return conversationsKraaft_(); },
    kraaftReprendre: function () { adminSeul_(user); return reprendreKraaft_(d, user); },
    kraaftAuteurs: function () { adminSeul_(user); return nommerAuteursKraaft_(d); },
    kraaftSync: function () { adminSeul_(user); return reglerSyncKraaft_(d); },
    mailTest: function () { return mailTest_(d.cle, user); },
    smsTest: function () { return smsTest_(d, user); },
    enregistrerAppareil: function () { return enregistrerAppareil_(d, user); },
    supprimerAppareil: function () { return supprimerAppareil_(d, user); },
    pushTest: function () { return pushTest_(user); },
    enregistrerHoraires: function () { return enregistrerHoraires_(d); },
    deroger: function () { return deroger_(d); },
    enregistrerCleFirebase: function () { return enregistrerCleFirebase_(d); },
    demoCharger: function () { return chargerDemo_(); },
    demoSupprimer: function () { return supprimerDemo_(); }
  };
  if (!ecritures[action]) throw erreur_('Action inconnue : ' + action);
  if (user.role !== 'admin' && ACTIONS_TECHNICIEN.indexOf(action) < 0) {
    throw erreur_('Cette action est réservée à l\'administrateur.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let resultat = null;
  try {
    resultat = ecritures[action]();
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  CACHE_ = {};
  const out = boot_(user);
  out.resultat = resultat;
  return out;
}

function adminSeul_(user) {
  if (user.role !== 'admin') throw erreur_('Seul un administrateur peut faire cette action.');
}

const estAdmin_ = function (user) { return user && user.role === 'admin'; };

/** Étapes où un dossier est un « chantier » visible par les techniciens */
function estChantier_(d) {
  return ['planifie', 'en_cours', 'termine'].indexOf(d.etape) >= 0 ||
    (d.dateDebut && ['commande', 'materiel'].indexOf(d.etape) >= 0);
}

/** Types de documents : [{ cle, lib }] */
function typesDocs_() {
  return String(lireReglages_().typesDocs || TYPES_DOCS_DEFAUT).split(',').map(function (x) {
    const p = x.split(':');
    return { cle: normaliser_(p[0]).trim().replace(/[^a-z0-9_]/g, ''), lib: (p[1] || p[0]).trim() };
  }).filter(function (t) { return t.cle; });
}

/** Dossiers de documents visibles par défaut (nouveau technicien) */
function docsTech_() {
  return String(lireReglages_().docsTech || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
}

/** Dossiers de documents qu'un utilisateur peut voir (l'administrateur voit tout) */
function docsDe_(user) {
  if (estAdmin_(user)) return typesDocs_().map(function (t) { return t.cle; });
  const u = utilisateur_(user.email) || user;
  const v = String(u.docs || '').trim();
  if (v === 'aucun') return [];
  if (!v) return docsTech_();
  return v.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
}

/** Dossiers visibles par au moins un technicien actif (ceux-là s'ouvrent par lien) */
function docsPartages_() {
  const vus = {};
  techniciensActifs_().forEach(function (u) { docsDe_(u).forEach(function (t) { vus[t] = true; }); });
  return Object.keys(vus);
}

/** Un utilisateur voit-il ce document ? */
function docVisible_(doc, user) {
  return estAdmin_(user) || doc.type === 'sav' || docsDe_(user).indexOf(doc.type) >= 0;
}

/**
 * Accès aux dossiers de documents, technicien par technicien (administrateur seulement).
 * d.acces = { email: ['plan', 'photo'…] } ; d.defaut = ['plan', …] pour les nouveaux techniciens.
 */
function enregistrerAccesDocs_(d) {
  const cles = typesDocs_().map(function (t) { return t.cle; });
  const propre = function (l) { return (l || []).filter(function (x) { return cles.indexOf(x) >= 0; }); };
  if (d.defaut) update_('Reglages', 'cle', 'docsTech', { valeur: propre(d.defaut).join(',') });
  Object.keys(d.acces || {}).forEach(function (email) {
    const u = utilisateur_(email);
    if (!u || u.role === 'admin') return;
    const l = propre(d.acces[email]);
    update_('Utilisateurs', 'email', u.email, { docs: l.length ? l.join(',') : 'aucun' });
  });
  CACHE_ = {};
  appliquerPartageDocs_();
}

function boot_(user) {
  const reg = lireReglages_();
  const admin = estAdmin_(user);
  // La clé SMS ne quitte jamais le programme Google : les écrans savent seulement si elle est remplie
  const regPublics = {};
  Object.keys(reg).forEach(function (k) { if (k !== 'smsCle') regPublics[k] = reg[k]; });
  regPublics.smsCleOk = reg.smsCle ? 'oui' : 'non';
  const compteFcm = compteFirebase_();
  regPublics.firebaseOk = compteFcm ? 'oui' : 'non';
  regPublics.assistantOk = iaConfig_().cle ? 'oui' : 'non';
  regPublics.kraaftOk = PropertiesService.getScriptProperties().getProperty('KRAAFT_CLE') ? 'oui' : 'non';
  regPublics.firebaseProjet = compteFcm ? compteFcm.project_id : '';
  const appareils = all_('Appareils');
  const dossiers = all_('Dossiers');
  const visibles = admin ? dossiers : dossiers.filter(estChantier_);
  // Montant d'une tranche : réservé à l'administrateur
  if (!admin) visibles.forEach(function (x) { x.trancheMontant = ''; });
  const ids = {};
  visibles.forEach(function (d) { ids[d.id] = true; });
  const pourMoi = function (x) { return admin || x.email === user.email; };
  return {
    ia: admin ? iaPublic_() : null,
    user: user,
    etapes: etapesAffichees_(reg),
    reglages: regPublics,
    typesDocs: typesDocs_(),
    mesDocs: docsDe_(user),
    mails: admin ? all_('Mails') : [],
    users: all_('Utilisateurs').map(function (u) {
      if (admin) {
        const c = JSON.parse(JSON.stringify(u));
        c.docsEffectifs = docsDe_(u);
        c.nbAppareils = appareils.filter(function (a) { return a.email === u.email; }).length;
        c.horairesLus = horairesPersonne_(u);
        c.deroge = u.derogation === jour_(new Date());
        c.accesMaintenant = (u.role === 'admin' || accesFerme_(u, new Date()) === '') ? 'oui' : 'non';
        return c;
      }
      return { email: u.email, nom: u.nom, role: u.role, actif: u.actif, telephone: u.telephone };
    }),
    dossiers: visibles,
    // SAV : visibles par tous (les montants du matériel seulement par l'administrateur)
    sav: all_('Sav'),
    // Chantiers sur lesquels un SAV peut être signalé (devis validés), même clos : visibles par tous pour le choix du chantier
    savChantiers: dossiers.filter(function (x) { return x.dateValidation && ['devis_a_faire', 'devis_envoye', 'refuse', 'ignore'].indexOf(x.etape) < 0; })
      .sort(function (a, b) { return String(b.dateFinChantier || b.dateValidation) < String(a.dateFinChantier || a.dateValidation) ? -1 : 1; })
      .map(function (x) { return { id: x.id, nom: x.chantier || x.client || x.titreRdv || 'Sans nom', client: x.client || '', lieu: x.lieu || '', etape: x.etape }; }),
    savLignes: all_('SavLignes').map(function (l) { if (!admin) l.montant = ''; return l; }),
    savDocs: all_('Documents').filter(function (x) { return x.type === 'sav'; }),
    commandes: all_('Commandes').filter(function (c) { return ids[c.dossierId]; }),
    travauxSupp: all_('TravauxSupp').filter(function (x) { return ids[x.dossierId]; }),
    resteAFaire: all_('ResteAFaire').filter(function (x) { return ids[x.dossierId]; }),
    factures: admin ? all_('Factures') : [],
    documents: all_('Documents').filter(function (x) { return ids[x.dossierId] && docVisible_(x, user); }),
    interventions: all_('Interventions').filter(function (x) { return ids[x.dossierId]; }),
    versionProgramme: VERSION_PROGRAMME,
    alerteAgenda: admin ? (PropertiesService.getScriptProperties().getProperty('ERREUR_AGENDA') || '') : '',
    mesAppareils: appareils.filter(function (a) { return a.email === user.email; })
      .map(function (a) { return { id: a.id, appareil: a.appareil, creeLe: a.creeLe, fin: String(a.jeton).slice(-12) }; }),
    nonLus: nonLus_(user, ids),
    derniersMessages: derniersNonLus_(user, ids),
    pointages: all_('Pointages').filter(pourMoi),
    conges: all_('Conges').filter(pourMoi),
    aujourdhui: jour_(new Date())
  };
}

function detailDossier_(id, user) {
  const dossier = trouver_('Dossiers', 'id', id);
  if (!dossier) throw erreur_('Dossier introuvable.');
  const admin = estAdmin_(user);
  if (!admin && !estChantier_(dossier)) throw erreur_('Ce dossier n\'est pas encore un chantier.');
  try { Object.assign(dossier, majTemps_(id)); } catch (e) { Logger.log('Temps : ' + e); }
  if (!admin) dossier.trancheMontant = '';
  const vuAvant = marquerLu_(user.email, id);
  return {
    vuAvant: vuAvant,
    dossier: dossier,
    commandes: all_('Commandes').filter(function (c) { return c.dossierId === id; }),
    factures: admin ? all_('Factures').filter(function (f) { return f.dossierId === id; }) : [],
    commentaires: all_('Commentaires').filter(function (c) { return c.dossierId === id; }),
    documents: all_('Documents').filter(function (x) { return x.dossierId === id && docVisible_(x, user); }),
    interventions: interventionsDe_(id),
    historique: admin ? all_('Historique').filter(function (h) { return h.dossierId === id; }).reverse() : []
  };
}

/* ==================================================================
 * 4. ACTIONS SUR LES DOSSIERS
 * ================================================================== */

function dossierOuErreur_(id) {
  const d = trouver_('Dossiers', 'id', id);
  if (!d) throw erreur_('Dossier introuvable.');
  return d;
}

function majDossier_(id, patch) {
  patch.majLe = horodatage_(new Date());
  update_('Dossiers', 'id', id, patch);
}

function changerEtape_(id, etape, user, note) {
  if (!ETAPES[etape]) throw erreur_('Étape inconnue.');
  dossierOuErreur_(id);
  majDossier_(id, { etape: etape });
  log_(id, user, ETAPES[etape], note || '');
}

/** Champs modifiables librement depuis la fiche */
function modifierDossier_(d, user) {
  const dos = dossierOuErreur_(d.id);
  const permis = ['client', 'lieu', 'numDevis', 'commentaireDevis', 'delaiRelance', 'prochaineRelance',
    'numCommande', 'chantier', 'dateDebut', 'dateFin', 'techniciens'];
  const patch = {};
  const changes = [];
  permis.forEach(function (k) {
    if (d.champs && d.champs[k] !== undefined && String(d.champs[k]) !== String(dos[k])) {
      patch[k] = String(d.champs[k]);
      changes.push(k);
    }
  });
  // Un nouveau délai de relance recalcule la prochaine relance
  if (patch.delaiRelance !== undefined && patch.prochaineRelance === undefined && dos.dateDevis && dos.etape === 'devis_envoye') {
    patch.prochaineRelance = jour_(ajouterJours_(dos.dateDevis, Number(patch.delaiRelance || delaiMail_('relance_client'))));
  }
  if (d.champs && d.champs.tempsValeur !== undefined) {
    const t = tempsPrevuDe_(d.champs.tempsValeur, d.champs.tempsUnite);
    if (t.tempsPrevu !== String(dos.tempsPrevu || '') || t.tempsUnite !== String(dos.tempsUnite || '') || t.tempsValeur !== String(dos.tempsValeur || '')) {
      Object.keys(t).forEach(function (k) { patch[k] = t[k]; });
      changes.push('temps prévu');
    }
  }
  if (!changes.length) return;
  majDossier_(d.id, patch);
  log_(d.id, user, 'Modification', changes.join(', '));
  if (patch.lieu !== undefined) {
    try { localiserParAdresse_(d.id, patch.lieu); } catch (e) { Logger.log('Localisation : ' + e); }
  }
}

function devisFait_(d, user) {
  const dos = dossierOuErreur_(d.id);
  if (!d.numDevis) throw erreur_('Le numéro de devis est obligatoire.');
  if (!d.client) throw erreur_('Le nom du client est obligatoire.');
  const today = jour_(new Date());
  const delai = Number(dos.delaiRelance || delaiMail_('relance_client'));
  majDossier_(d.id, {
    numDevis: d.numDevis, client: d.client, commentaireDevis: d.commentaire || '',
    dateDevis: today, prochaineRelance: jour_(ajouterJours_(today, delai)), etape: 'devis_envoye'
  });
  log_(d.id, user, 'Devis fait', 'N° ' + d.numDevis + (d.commentaire ? ' – ' + d.commentaire : ''));
  if (dos.eventKey) cocherAgenda_(dos.eventKey);
}

/** Tranches saisies à la validation du devis : [{nom, montant, desc, date}] (2 à 12, sinon aucune) */
function tranchesSaisies_(liste, minimum) {
  const l = (Array.isArray(liste) ? liste : []).filter(function (t) { return t && String(t.nom || '').trim(); });
  if (!l.length) return [];
  if (l.length < (minimum || 2)) throw erreur_('Pour un chantier par tranches, indiquez au moins 2 tranches (ou décochez la case).');
  if (l.length > 12) throw erreur_('12 tranches au maximum.');
  return l.map(function (t) {
    const m = String(t.montant === undefined || t.montant === null ? '' : t.montant).replace(/\s/g, '').replace(',', '.');
    if (m !== '' && !isFinite(Number(m))) throw erreur_('Montant de tranche invalide : ' + t.nom);
    return { nom: String(t.nom).trim().slice(0, 80), montant: m === '' ? '' : String(Math.round(Number(m) * 100) / 100),
      desc: String(t.desc || '').trim().slice(0, 500), date: String(t.date || '').slice(0, 10) };
  });
}

/** Champs propres à une tranche (le nom du chantier reprend le client et le nom de la tranche) */
function champsTranche_(dos, t, num, groupeId) {
  return { groupeId: groupeId, trancheNum: String(num), trancheNom: t.nom, trancheMontant: t.montant, trancheDesc: t.desc, trancheDate: t.date,
    chantier: (dos.client ? dos.client + ' – ' : '') + t.nom };
}

/** Crée le dossier d'une tranche (même client, même devis, même lieu) : il commence à « Matériel à commander » et suit tout le circuit */
function creerTranche_(origine, t, num, total, user) {
  const now = new Date();
  let id = nouvelId_('D');
  while (trouver_('Dossiers', 'id', id)) id = nouvelId_('D');
  const dos = {
    id: id, eventKey: '', dateRdv: origine.dateRdv, heureRdv: origine.heureRdv, titreRdv: origine.titreRdv, lieu: origine.lieu,
    descriptionRdv: origine.descriptionRdv, client: origine.client, etape: 'commande',
    numDevis: origine.numDevis, dateDevis: origine.dateDevis, commentaireDevis: origine.commentaireDevis,
    numCommande: origine.numCommande, dateValidation: origine.dateValidation,
    lat: origine.lat, lng: origine.lng, distanceKm: origine.distanceKm, zone: origine.zone,
    avancement: '0', demo: origine.demo || 'non', source: 'tranche', creeLe: horodatage_(now), majLe: horodatage_(now)
  };
  const ct = champsTranche_(origine, t, num, origine.groupeId || origine.id);
  Object.keys(ct).forEach(function (k) { dos[k] = ct[k]; });
  insert_('Dossiers', dos);
  log_(id, user, 'Tranche créée', t.nom + (total ? ' (tranche ' + num + ' sur ' + total + ')' : ' (tranche ' + num + ')') + (t.montant ? ' – ' + t.montant + ' €' : ''));
  return id;
}

/**
 * Retire une tranche qui n'a pas encore démarré (pas de commande passée, pas de planning) :
 * la fiche est supprimée, les autres tranches sont renumérotées ; s'il n'en reste qu'une, le dossier redevient un devis normal.
 */
function retirerTranche_(d, user) {
  const dos = dossierOuErreur_(d.id);
  if (!dos.groupeId) throw erreur_('Ce dossier n\'est pas une tranche.');
  const motif = motifObligatoire_(d);
  if (dos.etape !== 'commande' || dos.dateDebut) throw erreur_('Cette tranche a déjà démarré (matériel commandé ou chantier planifié) : elle ne peut plus être retirée.');
  if (all_('Commandes').some(function (c) { return c.dossierId === dos.id && c.statut === 'commandee'; })) {
    throw erreur_('Du matériel a déjà été commandé pour cette tranche : elle ne peut plus être retirée.');
  }
  const groupeId = dos.groupeId;
  effacerDossier_(dos, user, 'Tranche retirée – ' + motif, false);
  const restantes = all_('Dossiers').filter(function (x) { return x.groupeId === groupeId; })
    .sort(function (a, b) { return Number(a.trancheNum || 0) - Number(b.trancheNum || 0); });
  const nomAuto = function (x, nom) { return x.client ? x.client + ' – ' + nom : nom; };
  restantes.forEach(function (x, i) {
    const num = String(i + 1);
    if (restantes.length === 1) {
      // Plus qu'une tranche : retour à un devis normal (le nom de chantier automatique disparaît s'il n'est pas planifié)
      const patch = { groupeId: '', trancheNum: '', trancheNom: '', trancheMontant: '', trancheDesc: '', trancheDate: '' };
      if (x.chantier === nomAuto(x, x.trancheNom) && !x.dateDebut) patch.chantier = '';
      majDossier_(x.id, patch);
      log_(x.id, user, 'Devis de nouveau en un seul chantier', 'Les autres tranches ont été retirées');
    } else if (num !== String(x.trancheNum)) {
      const patch = { trancheNum: num };
      if (/^Tranche \d+$/.test(x.trancheNom || '')) {
        patch.trancheNom = 'Tranche ' + num;
        if (x.chantier === nomAuto(x, x.trancheNom)) patch.chantier = nomAuto(x, patch.trancheNom);
      }
      majDossier_(x.id, patch);
    }
  });
  return restantes.length;
}

/**
 * Découpe en tranches un devis DÉJÀ validé, ou ajoute des tranches à un chantier déjà découpé.
 *  - dossier pas encore découpé : d.tranches[0] décrit ce dossier (il devient la tranche 1, il garde son étape),
 *    les suivantes sont créées à « Matériel à commander » ;
 *  - dossier déjà découpé : toutes les tranches de d.tranches sont des nouvelles tranches.
 */
function ajouterTranches_(d, user) {
  const dos = dossierOuErreur_(d.id);
  if (!dos.dateValidation || ['devis_a_faire', 'devis_envoye', 'refuse', 'ignore'].indexOf(dos.etape) >= 0) {
    throw erreur_('Le devis doit d\'abord être validé par le client.');
  }
  const dejaDecoupe = !!dos.groupeId;
  const tranches = tranchesSaisies_(d.tranches, dejaDecoupe ? 1 : 2);
  if (!tranches.length) throw erreur_('Indiquez au moins une tranche.');
  const groupeId = dos.groupeId || dos.id;
  const freres = all_('Dossiers').filter(function (x) { return x.groupeId === groupeId; });
  if (freres.length + (dejaDecoupe ? tranches.length : tranches.length - 1) > 12) throw erreur_('12 tranches au maximum pour un même devis.');
  let num = freres.reduce(function (m, x) { return Math.max(m, Number(x.trancheNum || 0)); }, 0);
  let nouvelles = tranches;
  if (!dejaDecoupe) {
    // Ce dossier devient la tranche 1 : son nom de chantier, s'il en a déjà un, est conservé (planning, commandes)
    const ct = champsTranche_(dos, tranches[0], 1, groupeId);
    if (dos.chantier) delete ct.chantier;
    majDossier_(dos.id, ct);
    log_(dos.id, user, 'Devis découpé en tranches', tranches.length + ' tranches – celle-ci : ' + tranches[0].nom);
    num = 1;
    nouvelles = tranches.slice(1);
  }
  const total = (dejaDecoupe ? freres.length : 1) + nouvelles.length;
  const ids = nouvelles.map(function (t) {
    num++;
    return creerTranche_(trouver_('Dossiers', 'id', dos.id), t, num, total, user);
  });
  ids.forEach(function (idT) {
    envoyerMaintenant_('nouvelle_commande', varsDossier_(trouver_('Dossiers', 'id', idT)), idT);
  });
  return ids;
}

function reponseClient_(d, user) {
  const dos = dossierOuErreur_(d.id);
  const today = jour_(new Date());
  if (d.type === 'report') {
    if (!d.date) throw erreur_('Indiquez la date de la prochaine relance.');
    const notes = (dos.notesRelance ? dos.notesRelance + '\n' : '') + formatFr_(today) + ' : ' + (d.notes || 'report');
    majDossier_(d.id, { prochaineRelance: d.date, notesRelance: notes });
    resetRelance_('relance_client|' + d.id);
    log_(d.id, user, 'Relance : report', 'Nouvelle relance le ' + formatFr_(d.date) + (d.notes ? ' – ' + d.notes : ''));
  } else if (d.type === 'refuse') {
    majDossier_(d.id, { etape: 'refuse', motifRefus: d.motif || '', commentaireRefus: d.commentaire || '', dateCloture: today });
    log_(d.id, user, 'Devis refusé', (d.motif || '') + (d.commentaire ? ' – ' + d.commentaire : ''));
  } else if (d.type === 'valide') {
    const patch = { etape: 'commande', numCommande: d.numCommande || '', dateValidation: today };
    // Gros chantier par tranches : chaque tranche devient un dossier qui suit tout le circuit
    const tranches = tranchesSaisies_(d.tranches);
    const t = tranches.length ? {} : tempsPrevuDe_(d.tempsValeur, d.tempsUnite);
    Object.keys(t).forEach(function (k) { patch[k] = t[k]; });
    if (tranches.length) {
      const dosOrigine = dossierOuErreur_(d.id);
      const ct = champsTranche_(dosOrigine, tranches[0], 1, d.id);
      Object.keys(ct).forEach(function (k) { patch[k] = ct[k]; });
    }
    majDossier_(d.id, patch);
    log_(d.id, user, 'Devis validé', (d.numCommande ? 'Commande n° ' + d.numCommande : 'Numéro de commande à saisir') +
      (tranches.length ? ' – ' + tranches.length + ' tranches' : '') +
      (t.tempsPrevu ? ' – temps prévu : ' + libelleTemps_(Number(t.tempsPrevu)) : ''));
    const ids = [d.id];
    for (let i = 1; i < tranches.length; i++) ids.push(creerTranche_(trouver_('Dossiers', 'id', d.id), tranches[i], i + 1, tranches.length, user));
    ids.forEach(function (idT) {
      envoyerMaintenant_('nouvelle_commande', varsDossier_(trouver_('Dossiers', 'id', idT)), idT);
    });
  } else {
    throw erreur_('Réponse inconnue.');
  }
}

function ajouterCommande_(d, user) {
  const dos = dossierOuErreur_(d.dossierId);
  if (!d.fournisseur) throw erreur_('Indiquez le fournisseur.');
  if (!d.dateLivraison) throw erreur_('Indiquez la date de livraison.');
  const chantier = d.chantier || dos.chantier;
  if (!chantier) throw erreur_('Indiquez le nom du chantier.');
  const champs = {
    statut: 'commandee', fournisseur: d.fournisseur,
    dateCommande: d.dateCommande || jour_(new Date()), dateLivraison: d.dateLivraison, commentaire: d.commentaire || ''
  };
  const demande = d.commandeId ? trouver_('Commandes', 'id', d.commandeId) : null;
  if (demande) {
    // La liste demandée par le technicien devient une vraie commande
    update_('Commandes', 'id', demande.id, champs);
  } else {
    champs.id = nouvelId_('C'); champs.dossierId = d.dossierId; champs.demo = dos.demo; champs.creeLe = horodatage_(new Date());
    insert_('Commandes', champs);
  }
  const patch = { chantier: chantier };
  if (dos.etape === 'commande') patch.etape = 'materiel';
  majDossier_(d.dossierId, patch);
  log_(d.dossierId, user, 'Commande matériel', d.fournisseur + ' – livraison le ' + formatFr_(d.dateLivraison));
}

/** Plusieurs commandes d'un coup : d.lignes = [{dossierId, chantier, fournisseur, dateCommande, dateLivraison, commentaire}] */
function ajouterCommandes_(d, user) {
  const lignes = d.lignes || [];
  if (!lignes.length) throw erreur_('Aucune commande à enregistrer.');
  if (lignes.length > 30) throw erreur_('30 commandes au maximum à la fois.');
  // On contrôle tout avant d'enregistrer, pour ne rien enregistrer à moitié
  lignes.forEach(function (l, i) {
    if (!l.dossierId) throw erreur_('Ligne ' + (i + 1) + ' : choisissez le chantier.');
    dossierOuErreur_(l.dossierId);
    if (!l.fournisseur) throw erreur_('Ligne ' + (i + 1) + ' : indiquez le fournisseur.');
    if (!l.dateLivraison) throw erreur_('Ligne ' + (i + 1) + ' : indiquez la date de livraison.');
  });
  lignes.forEach(function (l) { ajouterCommande_(l, user); });
  return lignes.length;
}

function modifierCommande_(d, user) {
  const c = trouver_('Commandes', 'id', d.id);
  if (!c) throw erreur_('Commande introuvable.');
  const patch = {};
  ['fournisseur', 'dateCommande', 'dateLivraison', 'commentaire', 'demande'].forEach(function (k) {
    if (d[k] !== undefined) patch[k] = String(d[k]);
  });
  update_('Commandes', 'id', d.id, patch);
  if (patch.dateLivraison && patch.dateLivraison !== c.dateLivraison) {
    resetRelance_('livraison|' + d.id);
    resetRelance_('reception|' + d.id);
  }
  log_(c.dossierId, user, c.statut === 'demandee' ? 'Demande de matériel modifiée' : 'Commande modifiée', c.fournisseur || '');
}

/**
 * Bouton « Matériel à commander » (technicien) : la liste part par mail à l'administrateur
 * et reste dans le chantier, où l'on indiquera ensuite la commande puis la réception.
 */
function demanderMateriel_(d, user) {
  const dos = dossierOuErreur_(d.dossierId);
  // Nouvelle saisie : une liste d'articles, chacun avec son fournisseur → une demande par fournisseur, un seul mail
  if (Array.isArray(d.lignes)) {
    const groupes = {}, ordre = [];
    d.lignes.forEach(function (l) {
      const art = String(l.article || '').trim(), four = String(l.fournisseur || '').trim();
      if (!art) return;
      if (!four) throw erreur_('Indiquez le fournisseur de chaque article.');
      const cle = four.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      if (!groupes[cle]) { groupes[cle] = { fournisseur: four, articles: [] }; ordre.push(cle); }
      groupes[cle].articles.push(art);
    });
    if (!ordre.length) throw erreur_('Écrivez la liste du matériel.');
    const maintenant = horodatage_(new Date());
    let premier = '';
    const blocs = ordre.map(function (cle) {
      const g = groupes[cle], id = nouvelId_('C');
      if (!premier) premier = id;
      insert_('Commandes', {
        id: id, dossierId: dos.id, statut: 'demandee', demande: g.articles.join('\n'), fournisseur: g.fournisseur,
        demandePar: user.nom || user.email, dateDemande: jour_(new Date()), commentaire: d.commentaire || '', demo: dos.demo, creeLe: maintenant
      });
      return g.fournisseur + ' :\n' + g.articles.map(function (a) { return '- ' + a; }).join('\n');
    });
    const resume = blocs.join('\n\n');
    log_(dos.id, user, 'Matériel demandé (' + ordre.length + ' fournisseur' + (ordre.length > 1 ? 's' : '') + ')', resume.slice(0, 160));
    const vars = varsDossier_(dos);
    vars.demande_par = user.nom || user.email;
    vars.liste_materiel = resume + (d.commentaire ? '\n\n' + d.commentaire : '');
    envoyerMaintenant_('materiel_demande', vars, dos.id, 'materiel_demande|' + premier);
    return premier;
  }
  const liste = String(d.demande || '').trim();
  if (!liste) throw erreur_('Écrivez la liste du matériel.');
  const id = nouvelId_('C');
  insert_('Commandes', {
    id: id, dossierId: dos.id, statut: 'demandee', demande: liste, demandePar: user.nom || user.email,
    dateDemande: jour_(new Date()), commentaire: d.commentaire || '', demo: dos.demo, creeLe: horodatage_(new Date())
  });
  log_(dos.id, user, 'Matériel demandé', liste.slice(0, 120));
  const vars = varsDossier_(dos);
  vars.demande_par = user.nom || user.email;
  vars.liste_materiel = liste + (d.commentaire ? '\n\n' + d.commentaire : '');
  envoyerMaintenant_('materiel_demande', vars, dos.id, 'materiel_demande|' + id);
  return id;
}

function envoyerFichier_(d, user) {
  if (d.type === 'sav') return savFichier_(d, user);
  const dos = dossierOuErreur_(d.dossierId);
  if (!d.base64) throw erreur_('Fichier vide.');
  const types = typesDocs_().map(function (t) { return t.cle; });
  const estDoc = types.indexOf(d.type) >= 0;
  if (!estAdmin_(user)) {
    if (!estChantier_(dos)) throw erreur_('Ce dossier n\'est pas encore un chantier.');
    if (estDoc && docsDe_(user).indexOf(d.type) < 0) throw erreur_('Vous n\'avez pas accès à ce dossier de documents.');
  }
  const folder = dossierDrive_(dos);
  const blob = Utilities.newBlob(Utilities.base64Decode(d.base64), d.mime || 'application/octet-stream', d.nomFichier || d.nom || 'fichier');
  const file = folder.createFile(blob);
  // Partage : les documents visibles par les techniciens (et la discussion) s'ouvrent par lien,
  // les autres (devis, factures…) restent réservés aux administrateurs.
  const partage = !estDoc || docsPartages_().indexOf(d.type) >= 0;
  if (partage) partagerParLien_(file);
  if (d.type === 'ts') {
    const ts = trouver_('TravauxSupp', 'id', d.tsId);
    if (!ts || ts.dossierId !== dos.id) throw erreur_('Demande introuvable.');
    let ph = [];
    try { ph = JSON.parse(ts.photos || '[]'); } catch (e) { ph = []; }
    ph.push(file.getId());
    update_('TravauxSupp', 'id', ts.id, { photos: JSON.stringify(ph) });
    log_(dos.id, user, 'Photo ajoutée aux travaux supplémentaires', d.nom || '');
  } else if (estDoc) {
    insert_('Documents', {
      id: nouvelId_('P'), dossierId: dos.id, type: d.type, fichier: file.getId(), nom: d.nom || file.getName(),
      mime: d.mime || '', date: horodatage_(new Date()), auteur: user.nom || user.email, demo: dos.demo
    });
    const lib = (typesDocs_().filter(function (t) { return t.cle === d.type; })[0] || {}).lib || 'Document';
    log_(dos.id, user, 'Document déposé (' + lib + ')', d.nom || '');
  } else if (d.type === 'reception') {
    update_('Commandes', 'id', d.commandeId, { receptionPhoto: file.getId() });
    log_(dos.id, user, 'Photo de réception ajoutée', d.nom || '');
  } else {
    // Discussion du chantier : photo ou document joint à un message
    const image = /^image\//.test(d.mime || '');
    insert_('Commentaires', {
      id: nouvelId_('M'), dossierId: dos.id, date: horodatageSec_(new Date()), auteur: user.nom || user.email,
      auteurEmail: user.email, texte: d.texte || '', photo: image ? file.getId() : '',
      fichier: image ? '' : file.getId(), nomFichier: image ? '' : (d.nomFichier || d.nom || file.getName()),
      mime: d.mime || '', demo: dos.demo
    });
    log_(dos.id, user, image ? 'Photo dans la discussion' : 'Document dans la discussion', d.nom || '');
    marquerLu_(user.email, dos.id);
    notifierMessage_(dos, user, (d.texte ? d.texte + '\n' : '') + (image ? '📷 Une photo a été ajoutée.' : '📎 Document joint : ' + (d.nomFichier || d.nom || file.getName())));
  }
}

/* ==================================================================
 * SAV : demandes d'intervention après la fin d'un chantier
 * ================================================================== */

const LIB_STATUT_SAV = { a_traiter: 'À traiter', planifie: 'Planifié', fait: 'Fait', refuse: 'Refusé / hors garantie' };
const LIB_URGENCE_SAV = { bloquant: 'urgent', genant: 'gênant', cosmetique: 'détail' };

/** Clé secrète du programme (créée au premier besoin) : sert à signer les liens donnés aux clients */
function savJeton_(dossierId) {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('SAV_SECRET');
  if (!secret) { secret = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('SAV_SECRET', secret); }
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, dossierId + '|' + secret)).slice(0, 22);
}

/** Lien du formulaire client : un lien par chantier (chantier déjà connu), ou un lien unique sans dossierId */
function savLienClient_(dossierId) {
  const base = CONFIG.APP_URL + '/sav-client';
  return dossierId ? base + '?c=' + encodeURIComponent(dossierId) + '&k=' + savJeton_(dossierId) : base;
}

function varsSav_(s) {
  const dos = s.dossierId ? trouver_('Dossiers', 'id', s.dossierId) : null;
  const v = dos ? varsDossier_(dos) : { entreprise: lireReglages_().entreprise || '', client: s.clientNom || '', chantier: s.clientNom || '', lieu: s.clientAdresse || '', _id: '' };
  v.auteur = s.creePar || s.clientNom || '';
  v.urgence = LIB_URGENCE_SAV[s.urgence] || s.urgence || '';
  v.message = String(s.description || '').slice(0, 800);
  v.date = formatFr_(jour_(s.creeLe || new Date()));
  v.lien = CONFIG.APP_URL + '/?depuis=mail#/sav/' + s.id;
  return v;
}

function savAlerter_(s) {
  try { envoyerMaintenant_('sav_nouveau', varsSav_(s), s.dossierId || '', 'sav_nouveau|' + s.id); }
  catch (e) { Logger.log('Alerte SAV : ' + e); }
}

function savCreer_(d, user) {
  const description = String(d.description || '').trim();
  if (!description) throw erreur_('Décrivez le problème, à la voix ou au clavier.');
  const dos = d.dossierId ? dossierOuErreur_(d.dossierId) : null;
  const clientNom = String(d.clientNom || (dos ? (dos.client || '') : '')).trim();
  if (!dos && !clientNom) throw erreur_('Choisissez le chantier concerné, ou indiquez le nom du client.');
  const id = nouvelId_('S');
  const ligne = {
    id: id, dossierId: dos ? dos.id : '', statut: 'a_traiter', urgence: LIB_URGENCE_SAV[d.urgence] ? d.urgence : 'genant', garantie: '',
    description: description.slice(0, 3000), creePar: user.nom || user.email, creeEmail: user.email, creeLe: horodatage_(new Date()),
    source: 'interne', clientNom: clientNom, clientTel: d.clientTel || '', clientEmail: '', clientAdresse: d.clientAdresse || (dos ? (dos.lieu || '') : ''),
    datePrevue: '', responsable: '', dateFait: '', noteFin: '', majLe: horodatage_(new Date()), demo: dos ? dos.demo : ''
  };
  insert_('Sav', ligne);
  if (dos) log_(dos.id, user, 'SAV enregistré', description.slice(0, 120));
  savAlerter_(ligne);
  return { savId: id };
}

function savModifier_(d, user) {
  const s = trouver_('Sav', 'id', d.id);
  if (!s) throw erreur_('SAV introuvable.');
  const admin = estAdmin_(user);
  const champs = admin ? ['statut', 'urgence', 'garantie', 'datePrevue', 'responsable', 'noteFin', 'description', 'dossierId', 'clientNom', 'clientTel', 'clientAdresse', 'facturation']
    : ['statut', 'noteFin'];
  const patch = {};
  champs.forEach(function (k) { if (d[k] !== undefined) patch[k] = String(d[k]); });
  if (patch.statut !== undefined && !LIB_STATUT_SAV[patch.statut]) throw erreur_('Statut inconnu.');
  if (patch.urgence !== undefined && !LIB_URGENCE_SAV[patch.urgence]) throw erreur_('Urgence inconnue.');
  if (patch.garantie !== undefined && ['', 'oui', 'non'].indexOf(patch.garantie) < 0) throw erreur_('Garantie : oui, non ou à voir.');
  if (patch.facturation !== undefined && ['', 'a_facturer', 'facture'].indexOf(patch.facturation) < 0) throw erreur_('Facturation : à facturer, facturé ou vide.');
  if (patch.dossierId) dossierOuErreur_(patch.dossierId);
  if (patch.statut === 'fait' && s.statut !== 'fait') patch.dateFait = jour_(new Date());
  if (patch.statut && patch.statut !== 'fait') patch.dateFait = '';
  patch.majLe = horodatage_(new Date());
  update_('Sav', 'id', s.id, patch);
  const dossierLog = patch.dossierId || s.dossierId;
  if (dossierLog) log_(dossierLog, user, 'SAV modifié', (patch.statut ? 'Statut : ' + LIB_STATUT_SAV[patch.statut] : Object.keys(patch).filter(function (k) { return k !== 'majLe'; }).join(', ')));
}

function savSupprimer_(d, user) {
  const s = trouver_('Sav', 'id', d.id);
  if (!s) return;
  supprimerLignes_('SavLignes', function (l) { return l.savId === s.id; });
  all_('Documents').filter(function (x) { return x.type === 'sav' && x.element === s.id; }).forEach(function (x) {
    try { DriveApp.getFileById(x.fichier).setTrashed(true); } catch (e) { Logger.log('Corbeille SAV : ' + e); }
    delete_('Documents', 'id', x.id);
  });
  delete_('Sav', 'id', s.id);
  if (s.dossierId) log_(s.dossierId, user, 'SAV supprimé', String(s.description || '').slice(0, 80));
}

/** Heures passées ou matériel utilisé sur un SAV (le montant n'est saisi que par l'administrateur) */
function savLigne_(d, user) {
  const s = trouver_('Sav', 'id', d.savId);
  if (!s) throw erreur_('SAV introuvable.');
  const genre = d.genre === 'materiel' ? 'materiel' : 'temps';
  const libelle = String(d.libelle || '').trim();
  const l = {
    id: nouvelId_('L'), savId: s.id, genre: genre, date: d.date ? jour_(String(d.date)) : jour_(new Date()),
    email: user.email, qui: user.nom || user.email, libelle: libelle.slice(0, 200), heures: '', quantite: '', montant: '', creeLe: horodatage_(new Date())
  };
  if (genre === 'temps') {
    const h = Number(String(d.heures || '').replace(',', '.'));
    if (!(h > 0) || h > 24) throw erreur_('Indiquez un nombre d\'heures entre 0 et 24.');
    l.heures = String(Math.round(h * 4) / 4);
  } else {
    if (!libelle) throw erreur_('Indiquez le matériel utilisé.');
    l.quantite = String(d.quantite || '1').slice(0, 20);
    if (estAdmin_(user) && d.montant !== undefined && d.montant !== '') {
      const m = Number(String(d.montant).replace(',', '.'));
      if (!(m >= 0)) throw erreur_('Montant incorrect.');
      l.montant = String(Math.round(m * 100) / 100);
    }
  }
  insert_('SavLignes', l);
  if (s.dossierId) log_(s.dossierId, user, genre === 'temps' ? 'SAV : heures' : 'SAV : matériel', genre === 'temps' ? l.heures + ' h' : libelle);
}

function savLigneSupprimer_(d, user) {
  const l = trouver_('SavLignes', 'id', d.id);
  if (!l) return;
  if (!estAdmin_(user) && l.email !== user.email) throw erreur_('Vous ne pouvez retirer que vos propres lignes.');
  delete_('SavLignes', 'id', l.id);
}

/** Dossier Drive des fichiers d'un SAV : celui du chantier, ou un dossier « SAV » */
function savDossierDrive_(s) {
  const dos = s.dossierId ? trouver_('Dossiers', 'id', s.dossierId) : null;
  if (dos) return dossierDrive_(dos);
  const root = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER_ID'));
  const it = root.getFoldersByName('SAV sans chantier');
  return it.hasNext() ? it.next() : root.createFolder('SAV sans chantier');
}

function savCreerFichier_(s, base64, mime, nom, auteur) {
  const blob = Utilities.newBlob(Utilities.base64Decode(base64), mime || 'application/octet-stream', nom);
  const file = savDossierDrive_(s).createFile(blob);
  partagerParLien_(file);
  insert_('Documents', {
    id: nouvelId_('P'), dossierId: s.dossierId || '', type: 'sav', fichier: file.getId(), nom: nom, mime: mime || '',
    date: horodatage_(new Date()), auteur: auteur, demo: s.demo || '', element: s.id
  });
}

/** Photo ou message vocal ajouté à un SAV (depuis l'appli) */
function savFichier_(d, user) {
  const s = trouver_('Sav', 'id', d.savId);
  if (!s) throw erreur_('SAV introuvable.');
  if (!d.base64) throw erreur_('Fichier vide.');
  savCreerFichier_(s, d.base64, d.mime, d.nomFichier || d.nom || 'fichier', user.nom || user.email);
  if (s.dossierId) log_(s.dossierId, user, /^audio\//.test(d.mime || '') ? 'SAV : message vocal' : 'SAV : photo', d.nom || '');
}

/** Formulaire du client, sans connexion : ne fait que créer une demande (et lire le nom du chantier) */
function savPublic_(action, d) {
  const dos = d.c ? trouver_('Dossiers', 'id', d.c) : null;
  const lienValide = !!dos && String(d.k || '') === savJeton_(dos.id);
  if (d.c && !lienValide) throw erreur_('Ce lien n\'est plus valide. Demandez-en un nouveau à l\'entreprise.');
  const reg = lireReglages_();
  if (!moduleActif_('sav')) throw erreur_('Le formulaire n\'est pas disponible pour le moment.');
  if (action === 'savClientInfo') {
    return { entreprise: reg.entreprise || NOM_APPLI, chantier: dos ? (dos.chantier || dos.client || '') : '', lieu: dos ? (dos.lieu || '') : '', chantierConnu: !!dos };
  }
  if (action !== 'savClientEnvoi') throw erreur_('Action inconnue.');
  // Pot de miel : un robot remplit ce champ caché
  if (String(d.site || '').trim()) return { ok: true };
  const description = String(d.description || '').trim();
  const nom = String(d.nom || '').trim().slice(0, 100);
  const tel = String(d.tel || '').trim().slice(0, 30);
  const mail = String(d.email || '').trim().slice(0, 100);
  if (description.length < 5) throw erreur_('Décrivez le problème en quelques mots.');
  if (!nom) throw erreur_('Indiquez votre nom.');
  if (!tel && !mail) throw erreur_('Indiquez un téléphone ou une adresse mail pour qu\'on puisse vous rappeler.');
  if (!dos && !String(d.adresse || '').trim()) throw erreur_('Indiquez l\'adresse du chantier.');
  // Limite de demandes par heure (anti-abus) : 30 en tout, 5 par chantier
  const cache = CacheService.getScriptCache();
  const ck = 'savrl_all', cd = 'savrl_' + (dos ? dos.id : 'libre');
  const nAll = Number(cache.get(ck) || 0), nDos = Number(cache.get(cd) || 0);
  if (nAll >= 30 || nDos >= 5) throw erreur_('Trop de demandes en peu de temps. Réessayez dans une heure ou appelez-nous.');
  cache.put(ck, String(nAll + 1), 3600);
  cache.put(cd, String(nDos + 1), 3600);
  const photos = (d.photos || []).slice(0, 3);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let s;
  try {
    const id = nouvelId_('S');
    s = {
      id: id, dossierId: dos ? dos.id : '', statut: 'a_traiter', urgence: LIB_URGENCE_SAV[d.urgence] ? d.urgence : 'genant', garantie: '',
      description: description.slice(0, 3000), creePar: nom + ' (client)', creeEmail: '', creeLe: horodatage_(new Date()), source: 'client',
      clientNom: nom, clientTel: tel, clientEmail: mail, clientAdresse: dos ? (dos.lieu || '') : String(d.adresse || '').trim().slice(0, 200),
      datePrevue: '', responsable: '', dateFait: '', noteFin: '', majLe: horodatage_(new Date()), demo: dos ? dos.demo : ''
    };
    insert_('Sav', s);
    photos.forEach(function (p, i) {
      if (!p || !p.base64 || String(p.base64).length > 4 * 1024 * 1024) return;
      savCreerFichier_(s, p.base64, 'image/jpeg', 'Photo client ' + (i + 1) + '.jpg', nom + ' (client)');
    });
    if (dos) log_(dos.id, { nom: nom + ' (client)' }, 'SAV signalé par le client', description.slice(0, 120));
  } finally {
    lock.releaseLock();
  }
  savAlerter_(s);
  return { ok: true };
}


/** Le fichier s'ouvre avec son lien (sans compte particulier) ; le lien n'est donné que dans l'appli */
function partagerParLien_(file) {
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { Logger.log('Partage : ' + e); }
}
function retirerPartageLien_(file) {
  try { file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (e) { Logger.log('Partage : ' + e); }
}

/** Change le type d'un document (plan, devis, photo…) et adapte son partage */
function classerDocument_(d, user) {
  const doc = trouver_('Documents', 'id', d.id);
  if (!doc) throw erreur_('Document introuvable.');
  const types = typesDocs_();
  const t = types.filter(function (x) { return x.cle === d.type; })[0];
  if (!t) throw erreur_('Type de document inconnu.');
  update_('Documents', 'id', doc.id, { type: t.cle });
  try {
    const f = DriveApp.getFileById(doc.fichier);
    if (docsPartages_().indexOf(t.cle) >= 0) partagerParLien_(f); else retirerPartageLien_(f);
  } catch (e) { Logger.log('Classement : ' + e); }
  log_(doc.dossierId, user, 'Document classé en « ' + t.lib + ' »', doc.nom || '');
}

/** Après un changement de réglage, remet le partage de chaque document en accord avec son type */
function appliquerPartageDocs_() {
  const visibles = docsPartages_();
  all_('Documents').forEach(function (doc) {
    try {
      const f = DriveApp.getFileById(doc.fichier);
      if (visibles.indexOf(doc.type) >= 0) partagerParLien_(f); else retirerPartageLien_(f);
    } catch (e) { Logger.log('Partage ' + doc.id + ' : ' + e); }
  });
}

/* ------------------------------------------------------------------
 * Planning : périodes d'intervention, écrites dans l'agenda du compte principal
 * ------------------------------------------------------------------ */

const LIB_CRENEAU = { journee: 'journée', matin: 'matin', apres_midi: 'après-midi' };

function interventionsDe_(dossierId) {
  return all_('Interventions').filter(function (x) { return x.dossierId === dossierId; })
    .sort(function (a, b) {
      const ka = a.date + (a.creneau === 'apres_midi' ? '2' : '1');
      const kb = b.date + (b.creneau === 'apres_midi' ? '2' : '1');
      return ka < kb ? -1 : 1;
    });
}

/** Heures de début et de fin d'une intervention, selon les réglages */
function horairesIntervention_(date, creneau) {
  const reg = lireReglages_();
  const h = function (k) { return String(reg[k] || REGLAGES_DEFAUT[k]).split(':').map(Number); };
  const debut = creneau === 'apres_midi' ? h('apremDebut') : h('matinDebut');
  const fin = creneau === 'matin' ? h('matinFin') : h('apremFin');
  const p = String(date).split('-').map(Number);
  return {
    debut: new Date(p[0], p[1] - 1, p[2], debut[0], debut[1] || 0),
    fin: new Date(p[0], p[1] - 1, p[2], fin[0], fin[1] || 0)
  };
}

/**
 * Jours d'une période : le premier et le dernier jour gardent leur créneau,
 * les jours entre les deux sont des journées entières.
 */
function joursPeriode_(it) {
  const debut = it.date;
  const fin = it.dateFin && it.dateFin >= it.date ? it.dateFin : it.date;
  const out = [];
  for (let j = debut, n = 0; j <= fin && n < 90; j = jour_(ajouterJours_(j, 1)), n++) {
    let creneau = 'journee';
    if (j === debut) creneau = it.creneau || 'journee';
    else if (j === fin) creneau = it.creneauFin || 'journee';
    out.push({ date: j, creneau: creneau });
  }
  return out;
}

function libellePeriode_(it) {
  const jours = joursPeriode_(it);
  if (jours.length === 1) return formatFr_(it.date) + ' (' + LIB_CRENEAU[jours[0].creneau] + ')';
  return 'du ' + formatFr_(it.date) + ' (' + LIB_CRENEAU[jours[0].creneau] + ') au ' +
    formatFr_(jours[jours.length - 1].date) + ' (' + LIB_CRENEAU[jours[jours.length - 1].creneau] + ')';
}

/** Crée un rendez-vous pour chaque jour de la période ; renvoie la liste des identifiants */
function ecrireIntervention_(dos, it) {
  const cal = agenda_();
  const jours = joursPeriode_(it);
  const noms = String(it.techniciens !== undefined && it.techniciens !== '' ? it.techniciens : (dos.techniciens || '')).split(',').filter(Boolean).map(prenomDe_).join(', ');
  const titre = '🔨 ' + (dos.chantier || dos.client || 'Chantier') + ' – ' + (dos.client || '') + (noms ? ' (' + noms + ')' : '');
  return jours.map(function (j, i) {
    const t = horairesIntervention_(j.date, j.creneau);
    const notes = (it.travaux ? 'Travaux à faire :\n' + it.travaux + '\n\n' : '') +
      'Créneau : ' + LIB_CRENEAU[j.creneau] + (jours.length > 1 ? ' – jour ' + (i + 1) + ' sur ' + jours.length : '') +
      '\nDossier : ' + CONFIG.APP_URL + '/?depuis=mail#/dossier/' + dos.id;
    const ev = cal.createEvent(titre, t.debut, t.fin, { description: notes, location: dos.lieu || '' });
    try { ev.setTag('suiviAffaires', 'intervention'); } catch (e) { /* marque facultative */ }
    return ev.getId();
  });
}

/** Supprime les rendez-vous d'une période (identifiants séparés par des virgules) */
function effacerEvenement_(eventIds) {
  String(eventIds || '').split(',').filter(Boolean).forEach(function (id) {
    try {
      const ev = agenda_().getEventById(id);
      if (ev) ev.deleteEvent();
    } catch (e) { Logger.log('Suppression agenda : ' + e); }
  });
}

/** Supprime toutes les interventions d'un dossier (et leurs rendez-vous) */
function supprimerInterventions_(dossierId) {
  interventionsDe_(dossierId).forEach(function (it) {
    effacerEvenement_(it.eventId);
    delete_('Interventions', 'id', it.id);
  });
}

/**
 * Planifie le chantier : d.interventions = [{ id?, date, creneau, dateFin, creneauFin, travaux }].
 * Chaque période donne un rendez-vous par jour dans l'agenda ; à chaque enregistrement,
 * les rendez-vous des périodes modifiées ou retirées sont recréés ou supprimés.
 */
function planifier_(d, user) {
  const dos = dossierOuErreur_(d.id);
  const liste = (d.interventions || []).filter(function (x) { return x && x.date; });
  if (!liste.length) throw erreur_('Ajoutez au moins une période d\'intervention.');
  liste.forEach(function (x) {
    if (!x.dateFin) x.dateFin = x.date;
    if (x.dateFin < x.date) throw erreur_('Une période se termine avant de commencer (' + formatFr_(x.date) + ').');
    if (ecartJours_(x.date, x.dateFin) > 60) throw erreur_('Une période ne peut pas dépasser 60 jours.');
    if (!LIB_CRENEAU[x.creneau]) x.creneau = 'journee';
    if (!LIB_CRENEAU[x.creneauFin] || x.dateFin === x.date) x.creneauFin = x.dateFin === x.date ? x.creneau : 'journee';
    x.travaux = String(x.travaux || '').trim();
    // Techniciens de la période ; à défaut, ceux du chantier
    x.techniciens = String(x.techniciens !== undefined ? x.techniciens : (d.techniciens || '')).split(',')
      .map(function (e) { return e.trim().toLowerCase(); }).filter(Boolean).join(',');
  });
  const debuts = liste.map(function (x) { return x.date; }).sort();
  const fins = liste.map(function (x) { return x.dateFin; }).sort();
  // Techniciens du chantier = tous ceux prévus sur au moins une période
  const tous = {};
  liste.forEach(function (x) { x.techniciens.split(',').filter(Boolean).forEach(function (e) { tous[e] = true; }); });
  const patch = { dateDebut: debuts[0], dateFin: fins[fins.length - 1], techniciens: Object.keys(tous).join(',') };
  if (d.chantier) patch.chantier = d.chantier;
  if (['commande', 'materiel'].indexOf(dos.etape) >= 0) patch.etape = 'planifie';
  majDossier_(d.id, patch);
  const dosMaj = trouver_('Dossiers', 'id', d.id);
  const agendaOk = dos.demo !== 'oui';

  const existantes = interventionsDe_(d.id);
  const gardees = {};
  liste.forEach(function (x) { if (x.id) gardees[x.id] = true; });
  existantes.forEach(function (it) {
    if (!gardees[it.id]) { effacerEvenement_(it.eventId); delete_('Interventions', 'id', it.id); }
  });
  liste.forEach(function (x) {
    const ancienne = x.id ? existantes.filter(function (it) { return it.id === x.id; })[0] : null;
    if (ancienne) effacerEvenement_(ancienne.eventId);
    let eventIds = '';
    if (agendaOk) {
      try { eventIds = ecrireIntervention_(dosMaj, x).join(','); } catch (e) { Logger.log('Agenda : ' + e); }
    }
    const ligne = { date: x.date, creneau: x.creneau, dateFin: x.dateFin, creneauFin: x.creneauFin, travaux: x.travaux, eventId: eventIds, techniciens: x.techniciens };
    if (ancienne) update_('Interventions', 'id', ancienne.id, ligne);
    else {
      ligne.id = nouvelId_('I'); ligne.dossierId = d.id; ligne.demo = dos.demo; ligne.creeLe = horodatage_(new Date());
      insert_('Interventions', ligne);
    }
  });
  log_(d.id, user, 'Chantier planifié', liste.map(function (x) {
    const noms = x.techniciens.split(',').filter(Boolean).map(prenomDe_).join(', ');
    return libellePeriode_(x) + (noms ? ' (' + noms + ')' : '');
  }).join(', '));
  try { majTemps_(d.id); } catch (e) { Logger.log('Temps : ' + e); }
  if (!dosMaj.lat && dosMaj.lieu) {
    try { localiserParAdresse_(d.id, dosMaj.lieu); } catch (e) { Logger.log('Localisation : ' + e); }
  }
}

/* ==================================================================
 * ASSISTANT (Claude) : réservé aux administrateurs
 * Il lit les données, répond, rédige des documents. Toute modification est PROPOSÉE
 * à l'administrateur, qui valide d'un clic (assistantAppliquer_). La clé se met dans
 * Paramètres du projet > Propriétés du script : CLAUDE_CLE.
 * ================================================================== */

const ASSISTANT_MODELE = 'claude-sonnet-5-5';
const ASSISTANT_LIMITE_JOUR = 150;      // échanges par jour, tous administrateurs confondus (garde-fou de coût)
const ASSISTANT_ETAPES_OK = Object.keys(ETAPES);

/** Actions de l'appli que l'IA peut faire : [ce que ça fait, champs de « donnees »] */
const IA_ACTIONS = {
  creerDossier: ["Créer un dossier (arrive dans Devis à faire, ou Devis envoyé avec numDevis)", "client*, lieu, notes, dateRdv (AAAA-MM-JJ), numDevis"],
  modifierDossier: ["Modifier un dossier", "id*, champs* = { client, chantier, lieu, numDevis, commentaireDevis, delaiRelance, prochaineRelance, numCommande, dateDebut, dateFin, techniciens (adresses séparées par des virgules), tempsValeur, tempsUnite (jour | demi | heure) }"],
  etape: ["Changer l'étape (le statut) d'un dossier, sans autre effet", "id*, etape* (" + Object.keys(ETAPES).join(' | ') + "), note"],
  devisFait: ["Le devis est fait et envoyé : le dossier passe en Devis envoyé (relances automatiques)", "id*, numDevis*, commentaire"],
  reponseClient: ["Réponse du client à un devis envoyé : validé (devient un chantier, mail au bureau), refusé ou relance reportée", "id*, type* (valide | refuse | report), numCommande, tempsValeur, tempsUnite (jour | demi | heure), tranches [{ nom, montant, description, date }], motif, commentaire (refus), date, notes (report)"],
  ignorer: ["Ignorer un dossier venu de l'agenda", "id*"],
  ajouterTranches: ["Découper un chantier en tranches", "id*, tranches* [{ nom, montant, description, date }]"],
  ajouterCommande: ["Enregistrer une commande de matériel passée", "dossierId*, fournisseur*, dateLivraison*, dateCommande, chantier, commentaire, commandeId (si c'est la demande d'un technicien)"],
  ajouterCommandes: ["Enregistrer plusieurs commandes d'un coup", "lignes* [{ dossierId, fournisseur, dateCommande, dateLivraison, commentaire }]"],
  modifierCommande: ["Modifier une commande", "id*, fournisseur, dateCommande, dateLivraison, commentaire, statut"],
  demanderMateriel: ["Demande de matériel pour un chantier (une ligne par article)", "dossierId*, lignes* [{ article, fournisseur }], commentaire"],
  receptionCommande: ["Réception d'une commande", "id*, statut* (conforme | non_conforme | partielle), dateReception, numBL, receptionPar, commentaire, nouvelleDate (si partielle)"],
  tsDecider: ["Accepter ou refuser des travaux supplémentaires", "id*, decision* (accepte | refuse), motif"],
  rafAjouter: ["Ajouter des points au reste à faire d'un chantier (un par ligne)", "dossierId*, libelle*"],
  rafCocher: ["Cocher ou décocher un point du reste à faire", "id*, fait* (true | false)"],
  rafValider: ["Valider le reste à faire d'un chantier", "dossierId*"],
  planifier: ["Planifier un chantier (périodes d'intervention, techniciens)", "id*, interventions* [{ date, dateFin, creneau (journee | matin | apresmidi), techniciens, note }], techniciens, chantier"],
  avancement: ["Mettre à jour l'avancement d'un chantier", "id*, pct* (0 à 100)"],
  commentaire: ["Écrire un message dans la discussion d'un dossier (prévient l'équipe)", "id*, texte*"],
  modifierCommentaire: ["Corriger un message", "id*, texte*"],
  demandeFactureInter: ["Demander une facture intermédiaire", "id*, pct* (1 à 99), commentaire"],
  chantierTermine: ["Déclarer un chantier terminé (passe à facturer)", "id*, pvStatut (sans_reserve | avec_reserves | refuse), commentaire"],
  factureFaite: ["Noter une facture comme faite", "factureId*"],
  sansFacture: ["Clore sans facture (garantie…)", "factureId*, motif"],
  modifierFacture: ["Modifier une demande de facture", "id*, pourcentage, commentaire"],
  enregistrerPV: ["Enregistrer l'état du PV de réception", "id*, pvStatut* (sans_reserve | avec_reserves | refuse), reserves, sansMail (true pour ne pas envoyer le mail)"],
  renommerDocument: ["Renommer un document", "id*, nom*"],
  classerDocument: ["Changer un document de dossier", "id*, type*"],
  savCreer: ["Créer une demande SAV", "description*, dossierId, clientNom, clientTel, clientAdresse, urgence (bloquant | genant | cosmetique)"],
  savModifier: ["Modifier un SAV", "id*, statut (a_traiter | planifie | fait | refuse), urgence, garantie (oui | non | vide), datePrevue, responsable, noteFin, description, facturation (a_facturer | facture | vide)"],
  savLigne: ["Ajouter des heures ou du matériel à un SAV", "savId*, genre* (temps | materiel), heures, libelle, quantite, montant, date"],
  localiserChantier: ["Mettre l'adresse d'un chantier", "id*, adresse*, mode: 'adresse'"],
  enregistrerPointage: ["Remplir la journée d'un technicien (présence et lieux)", "email*, date* (pas dans le futur), statut* (present | absent), lieux [{ dossierId } ou { libre: 'atelier' }], motif, commentaire"],
  demanderConge: ["Saisir une absence (valider: true pour l'accepter tout de suite)", "email*, motif* (voir Reglages.motifsAbsence), dateDebut*, dateFin, creneauDebut, creneauFin (journee | matin | apresmidi), commentaire, valider"],
  deciderConge: ["Accepter ou refuser une demande d'absence", "id*, decision* (accepte | refuse), reponse"],
  scannerAgenda: ["Lire l'agenda maintenant (crée les dossiers des nouveaux rendez-vous)", "(rien)"],
  dossierDepuisAgenda: ["Créer un dossier à partir d'un rendez-vous trouvé dans l'agenda", "key* (clé donnée par chercherAgenda)"],
  chercherAgenda: ["Chercher dans l'agenda (lecture)", "mots*, du, au"],
  trajetsPdf: ["Faire le relevé des trajets en PDF (rangé dans Drive)", "du*, au*, email (vide = toute l'équipe)"],
  envoyerMail: ["Envoyer un mail (en mode test, il part vers l'adresse de test)", "a* (adresses séparées par des virgules), objet*, texte*, dossierId"],
  mailTest: ["Envoyer un mail d'essai d'un modèle de mail", "cle*"],
  enregistrerMails: ["Modifier les mails automatiques (seuls les champs donnés changent)", "mails* [{ cle*, active (oui | non), destinataires, delaiJours, rythmeJours, jours, heure, objet, texte, copieTechniciens, sms, push (oui | non | seule) }]"],
  reglages: ["Modifier les réglages (seuls les champs donnés changent ; voir la table Reglages)", "champs* = { cle: valeur }"],
  utilisateur: ["Mettre à jour une personne de l'équipe (ajout, changement ou désactivation)", "email*, nom, role (admin | technicien), actif (oui | non), telephone, sms (oui | non), chantiers (oui : un administrateur qui va aussi sur les chantiers)"],
  enregistrerAccesDocs: ["Dossiers de documents que chaque technicien peut ouvrir", "acces = { email: [types] }, defaut = [types]"],
  deroger: ["Ouvrir l'appli à un technicien pour la journée, en dehors de ses horaires", "email*, ouvrir* (true | false)"]
};

/** Suppressions : jamais faites seules, l'administrateur clique pour valider */
const IA_SUPPRESSIONS = {
  supprimerDossier: ["Supprimer un dossier et tout ce qui lui est rattaché", "id*, motif*"],
  fusionnerDossiers: ["Fusionner des dossiers (les autres sont supprimés)", "principal*, autres* [ids], nombre* (total)"],
  supprimerCommande: ["Supprimer une commande", "id*"],
  annulerReception: ["Annuler la réception d'une commande", "id*"],
  supprimerDocument: ["Supprimer un document", "id*"],
  savSupprimer: ["Supprimer une demande SAV", "id*"],
  savLigneSupprimer: ["Supprimer une ligne d'heures ou de matériel d'un SAV", "id*"],
  supprimerFacture: ["Supprimer une demande de facture", "id*"],
  annulerFacture: ["Annuler une facture marquée faite", "id*"],
  supprimerCommentaire: ["Supprimer un message", "id*"],
  supprimerPointage: ["Supprimer une journée déclarée", "id*"],
  annulerConge: ["Annuler une absence", "id*"],
  rafSupprimer: ["Retirer un point du reste à faire", "id*"],
  retirerTranche: ["Retirer une tranche", "id*"],
  etapePrecedente: ["Revenir à l'étape précédente d'un dossier", "id*"]
};

/** Réglages que l'IA ne lit ni ne change (secrets) */
const IA_REGLAGES_SECRETS = ['smsCle'];

const ASSISTANT_OUTILS = [
  { name: 'lire_donnees', description: "Lit n'importe quelle table de l'appli : Dossiers, Commandes, Factures, Commentaires (messages), Documents, Interventions (planning), Historique, Pointages (journées), Conges, Utilisateurs, Mails (modèles), Reglages, Sav, SavLignes, TravauxSupp, ResteAFaire, Journal (mails envoyés)… Filtres : id, dossierId, texte (mots), champ + valeur. Table « actions » : la liste de tout ce que tu peux faire avec faire_action et leurs champs.",
    input_schema: { type: 'object', properties: {
      table: { type: 'string' }, id: { type: 'string' }, dossierId: { type: 'string' }, texte: { type: 'string' },
      champ: { type: 'string' }, valeur: { type: 'string' }, limite: { type: 'integer' } }, required: ['table'] } },
  { name: 'faire_action', description: "Fait une action de l'appli au nom de l'administrateur, comme s'il cliquait (créer, modifier, changer d'étape, planifier, commandes, SAV, équipe, absences, réglages, mails…). Les suppressions sont seulement proposées : l'administrateur clique pour valider. Actions possibles : " + Object.keys(IA_ACTIONS).join(', ') + ". Suppressions (à valider) : " + Object.keys(IA_SUPPRESSIONS).join(', ') + ". Pour connaître les champs de chaque action : lire_donnees avec table « actions ».",
    input_schema: { type: 'object', properties: {
      action: { type: 'string', description: 'Nom de l\'action' },
      donnees: { type: 'object', description: 'Champs de l\'action (voir table « actions »)' } }, required: ['action', 'donnees'] } },
  { name: 'situation', description: "Point de situation : nombre de dossiers par étape, devis à relancer, SAV à traiter, chantiers en cours avec leur avancement.",
    input_schema: { type: 'object', properties: {} } },
  { name: 'chercher_dossiers', description: "Cherche des dossiers (devis, commandes, chantiers) par mot (client, chantier, lieu, numéro de devis ou de commande) et/ou par étape. Renvoie au plus 25 dossiers avec leur identifiant.",
    input_schema: { type: 'object', properties: {
      texte: { type: 'string', description: 'Mot à chercher (facultatif)' },
      etape: { type: 'string', enum: Object.keys(ETAPES), description: "Étape du dossier (facultatif)" } } } },
  { name: 'lire_dossier', description: "Détail d'un dossier : coordonnées, dates, avancement, derniers messages, dernier historique, SAV liés.",
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'lister_sav', description: "Liste des demandes SAV (avec heures passées).",
    input_schema: { type: 'object', properties: { statut: { type: 'string', enum: ['a_traiter', 'planifie', 'fait', 'refuse'] } } } },
  { name: 'proposer_avancement', description: "Sert à mettre à jour le pourcentage d'avancement d'un chantier. Fait tout de suite.",
    input_schema: { type: 'object', properties: { dossierId: { type: 'string' }, pct: { type: 'integer', minimum: 0, maximum: 100 } }, required: ['dossierId', 'pct'] } },
  { name: 'proposer_etape', description: "Change l'étape (le statut) d'un dossier : " + Object.keys(ETAPES).map(function (k) { return k + ' = ' + ETAPES[k]; }).join(', ') + ". Fait tout de suite. Pour une validation de devis avec numéro de commande, préférer faire_action reponseClient.",
    input_schema: { type: 'object', properties: { dossierId: { type: 'string' }, etape: { type: 'string', enum: ASSISTANT_ETAPES_OK }, note: { type: 'string' } }, required: ['dossierId', 'etape'] } },
  { name: 'proposer_note', description: "Sert à enregistrer un texte (compte rendu de chantier ou de rendez-vous) dans les messages du dossier. Fait tout de suite.",
    input_schema: { type: 'object', properties: { dossierId: { type: 'string' }, texte: { type: 'string' } }, required: ['dossierId', 'texte'] } },
  { name: 'proposer_sav_modif', description: "Sert à modifier une demande SAV existante (statut, urgence, garantie, date d'intervention, note, description). Utiliser l'identifiant donné par lister_sav. Fait tout de suite.",
    input_schema: { type: 'object', properties: { savId: { type: 'string' }, statut: { type: 'string', enum: ['a_traiter', 'planifie', 'fait', 'refuse'] },
      urgence: { type: 'string', enum: ['bloquant', 'genant', 'cosmetique'] }, garantie: { type: 'string', enum: ['oui', 'non', ''], description: "oui = sous garantie, non = facturable, vide = à voir" },
      datePrevue: { type: 'string', description: 'AAAA-MM-JJ' }, noteFin: { type: 'string' }, description: { type: 'string' },
      facturation: { type: 'string', enum: ['a_facturer', 'facture', ''], description: 'a_facturer = à facturer, facture = facturé, vide = rien à facturer' },
      responsable: { type: 'string', description: 'Nom ou adresse mail du responsable (une personne de l\'équipe)' }, dossierId: { type: 'string', description: 'Rattacher au dossier' },
      clientNom: { type: 'string' }, clientTel: { type: 'string' }, clientAdresse: { type: 'string' } }, required: ['savId'] } },
  { name: 'proposer_sav_suppression', description: "PROPOSE de supprimer définitivement une demande SAV (avec ses heures, son matériel et ses photos). L'administrateur doit cliquer pour valider.",
    input_schema: { type: 'object', properties: { savId: { type: 'string' } }, required: ['savId'] } },
  { name: 'proposer_sav_heures', description: "Sert à ajouter des heures passées sur une demande SAV (de 0,25 à 24 h). Fait tout de suite.",
    input_schema: { type: 'object', properties: { savId: { type: 'string' }, heures: { type: 'number' }, libelle: { type: 'string' }, date: { type: 'string', description: 'AAAA-MM-JJ, sinon aujourd\'hui' } }, required: ['savId', 'heures'] } },
  { name: 'proposer_sav_materiel', description: "Sert à ajouter du matériel utilisé sur une demande SAV. Fait tout de suite.",
    input_schema: { type: 'object', properties: { savId: { type: 'string' }, libelle: { type: 'string' }, quantite: { type: 'string' }, montant: { type: 'number', description: 'En euros, facultatif' } }, required: ['savId', 'libelle'] } },
  { name: 'proposer_dossier', description: "Sert à créer un nouveau dossier (client et chantier). Avant, vérifier avec chercher_dossiers qu'il n'existe pas déjà. Par défaut il arrive dans « Devis à faire ». Avec un numéro de devis, il arrive dans « Devis envoyé » (relances automatiques). Avec devisValide = true, il devient directement un chantier au stade « Devis validé » (mail « nouvelle commande » au bureau). Fait tout de suite.",
    input_schema: { type: 'object', properties: {
      clientNom: { type: 'string', description: 'Nom du client' },
      chantier: { type: 'string', description: 'Nom du chantier (ex. : Dupont Tosse), facultatif' },
      lieu: { type: 'string', description: 'Adresse ou commune' },
      notes: { type: 'string', description: 'Ce qu\'il faut faire, contexte, téléphone…' },
      dateRdv: { type: 'string', description: 'Date du rendez-vous ou du premier contact, AAAA-MM-JJ (défaut : aujourd\'hui)' },
      numDevis: { type: 'string', description: 'Numéro du devis s\'il est déjà envoyé' },
      devisValide: { type: 'boolean', description: 'true si le client a déjà accepté : le dossier devient un chantier' },
      numCommande: { type: 'string', description: 'Numéro de commande, si devisValide' },
      heuresPrevues: { type: 'number', description: 'Temps prévu pour le chantier, en heures, si devisValide' } }, required: ['clientNom'] } },
  { name: 'proposer_sav', description: "Sert à créer une demande SAV. Indiquer le dossier si on le connaît, sinon le nom du client. Fait tout de suite.",
    input_schema: { type: 'object', properties: {
      dossierId: { type: 'string' }, clientNom: { type: 'string' }, description: { type: 'string' },
      urgence: { type: 'string', enum: ['bloquant', 'genant', 'cosmetique'] } }, required: ['description'] } }
];

function assistantSysteme_() {
  const r = lireReglages_();
  return "Tu es l'assistant de l'administrateur de " + (r.entreprise || 'l\'entreprise') + ", une entreprise d'électricité (installations, rénovation, dépannage). Nous sommes le " + jour_(new Date()) + ".\n" +
    "Tu aides à suivre les devis, commandes, chantiers et SAV de l'appli, et tu rédiges des documents.\n" +
    "Règles :\n" +
    "- Réponds en français simple, court, sans jargon ni mise en forme lourde (pas de tableaux, pas de titres) : ta réponse peut être lue à voix haute.\n" +
    "- Appuie-toi uniquement sur les outils pour les faits (clients, dates, montants, avancements). N'invente rien ; si tu ne sais pas, dis-le.\n" +
    "- Tu as accès à toutes les données (lire_donnees) et tu peux tout faire dans l'appli (faire_action et les outils proposer_*) : les changements se font tout de suite, dis clairement ce que tu as fait. Seules les suppressions attendent le clic de l'administrateur.\n" +
    "- Avant d'agir, vérifie que tu as le bon dossier (ou la bonne personne). Si c'est ambigu, ou si la demande est importante et floue, demande d'abord.\n" +
    "- Pour un champ ou une action que tu ne connais pas, lis la table « actions » avec lire_donnees.\n" +
    "- Si plusieurs dossiers peuvent correspondre à ce qui est dit, demande lequel avant de proposer une modification.\n" +
    "- Mails et courriers : rédige le texte complet (objet puis corps), vouvoiement, ton aimable et direct, signé « " + (r.entreprise || 'L\'équipe') + " ». Tu peux l'envoyer avec faire_action envoyerMail, seulement si l'administrateur le demande ; sinon, montre-le d'abord.\n" +
    "- Compte rendu : factuel, daté, avec ce qui a été fait, ce qui reste, les points à surveiller.\n" +
    "- Urgence d'un SAV : bloquant = « Urgent », genant = « Gênant », cosmetique = « Détail » (utilise ces mots avec l'administrateur).\n" +
    "- Les étapes d'un dossier, dans l'ordre : " + Object.keys(ETAPES).map(function (k) { return k + ' = ' + ETAPES[k]; }).join(' ; ') + '.';
}

function assistantExecuter_(nom, a) {
  const aujourd = jour_(new Date());
  const court = function (x) { return { id: x.id, client: x.client || '', chantier: x.chantier || '', lieu: x.lieu || '', etape: ETAPES[x.etape] || x.etape,
    avancement: x.avancement || '0', numDevis: x.numDevis || '', numCommande: x.numCommande || '', prochaineRelance: x.prochaineRelance || '',
    dateDebut: x.dateDebut || '', dateFin: x.dateFin || '', techniciens: x.techniciens || '' }; };
  const reels = function () { return all_('Dossiers').filter(function (x) { return x.demo !== 'oui'; }); };
  if (nom === 'situation') {
    const dos = reels(), par = {};
    dos.forEach(function (x) { par[ETAPES[x.etape] || x.etape] = (par[ETAPES[x.etape] || x.etape] || 0) + 1; });
    return {
      parEtape: par,
      devisARelancer: dos.filter(function (x) { return x.etape === 'devis_envoye' && x.prochaineRelance && x.prochaineRelance <= aujourd; }).map(court).slice(0, 15),
      chantiersEnCours: dos.filter(function (x) { return x.etape === 'en_cours'; }).map(court),
      savATraiter: all_('Sav').filter(function (s) { return s.statut === 'a_traiter'; }).length
    };
  }
  if (nom === 'chercher_dossiers') {
    const t = String(a.texte || '').toLowerCase().trim();
    return reels().filter(function (x) {
      if (a.etape && x.etape !== a.etape) return false;
      if (!t) return true;
      return [x.client, x.chantier, x.lieu, x.numDevis, x.numCommande, x.titreRdv].join(' ').toLowerCase().indexOf(t) >= 0;
    }).slice(0, 25).map(court);
  }
  if (nom === 'lire_dossier') {
    const x = trouver_('Dossiers', 'id', String(a.id || ''));
    if (!x) return { erreur: 'Dossier introuvable.' };
    const msgs = all_('Commentaires').filter(function (m) { return m.dossierId === x.id; }).slice(-8)
      .map(function (m) { return { date: m.date, auteur: m.auteur, texte: String(m.texte || '').slice(0, 400) }; });
    const hist = all_('Historique').filter(function (h) { return h.dossierId === x.id; }).slice(-8)
      .map(function (h) { return h.date + ' ' + h.qui + ' : ' + h.action + (h.note ? ' (' + h.note + ')' : ''); });
    const savs = all_('Sav').filter(function (s) { return s.dossierId === x.id; })
      .map(function (s) { return { id: s.id, statut: s.statut, urgence: s.urgence, description: String(s.description || '').slice(0, 200) }; });
    const o = court(x);
    o.dateDevis = x.dateDevis || ''; o.dateValidation = x.dateValidation || ''; o.dateFinChantier = x.dateFinChantier || '';
    o.commentaireDevis = x.commentaireDevis || ''; o.tempsPrevu = x.tempsPrevu || ''; o.tempsPasse = x.tempsPasse || '';
    return { dossier: o, derniersMessages: msgs, historique: hist, sav: savs };
  }
  if (nom === 'lister_sav') {
    return all_('Sav').filter(function (s) { return !a.statut || s.statut === a.statut; }).slice(-30).map(function (s) {
      const d = s.dossierId && trouver_('Dossiers', 'id', s.dossierId);
      const h = all_('SavLignes').filter(function (l) { return l.savId === s.id && l.genre === 'temps'; })
        .reduce(function (t, l) { return t + (Number(l.heures) || 0); }, 0);
      return { id: s.id, chantier: d ? (d.chantier || d.client) : (s.clientNom || ''), statut: s.statut, urgence: s.urgence, cree: s.creeLe,
        description: String(s.description || '').slice(0, 200), heures: h, facturation: s.facturation || '', garantie: s.garantie || '', responsable: s.responsable || '', datePrevue: s.datePrevue || '' };
    });
  }
  return { erreur: 'Outil inconnu.' };
}

/** Transforme une demande de l'IA en proposition lisible (rien n'est modifié ici) */
function assistantProposition_(nom, a) {
  const nomDossier = function (id) { const x = id && trouver_('Dossiers', 'id', String(id)); return x ? (x.chantier || x.client || 'dossier') + (x.client && x.chantier ? ' (' + x.client + ')' : '') : ''; };
  if (nom === 'proposer_avancement') {
    const n = nomDossier(a.dossierId); if (!n) return { erreur: 'Dossier introuvable : cherche-le d\'abord avec chercher_dossiers.' };
    const pct = Math.max(0, Math.min(100, Math.round(Number(a.pct) || 0)));
    return { type: 'avancement', args: { dossierId: String(a.dossierId), pct: pct }, resume: 'Passer l\'avancement de ' + n + ' à ' + pct + ' %.' };
  }
  if (nom === 'proposer_etape') {
    const n = nomDossier(a.dossierId); if (!n) return { erreur: 'Dossier introuvable.' };
    if (ASSISTANT_ETAPES_OK.indexOf(a.etape) < 0) return { erreur: 'Étape non autorisée.' };
    return { type: 'etape', args: { dossierId: String(a.dossierId), etape: a.etape, note: String(a.note || '').slice(0, 200) }, resume: n + ' passé à l\'étape « ' + ETAPES[a.etape] + ' ».' };
  }
  if (nom === 'proposer_note') {
    const n = nomDossier(a.dossierId); if (!n) return { erreur: 'Dossier introuvable.' };
    const t = String(a.texte || '').trim(); if (!t) return { erreur: 'Texte vide.' };
    return { type: 'note', args: { dossierId: String(a.dossierId), texte: t.slice(0, 4000) }, resume: 'Enregistrer ce compte rendu dans les messages de ' + n + '.', apercu: t.slice(0, 600) };
  }
  if (nom === 'proposer_sav_modif' || nom === 'proposer_sav_heures' || nom === 'proposer_sav_materiel' || nom === 'proposer_sav_suppression') {
    const sv = trouver_('Sav', 'id', String(a.savId || ''));
    if (!sv) return { erreur: 'SAV introuvable : cherche son identifiant avec lister_sav.' };
    const dd = sv.dossierId && trouver_('Dossiers', 'id', sv.dossierId);
    const qui = dd ? (dd.chantier || dd.client) : (sv.clientNom || 'sans nom');
    if (nom === 'proposer_sav_suppression') return { type: 'sav_suppr', args: { savId: sv.id }, resume: 'SUPPRIMER définitivement le SAV de ' + qui + ' (avec ses heures, son matériel et ses photos).' };
    if (nom === 'proposer_sav_heures') {
      const h = Number(String(a.heures).replace(',', '.'));
      if (!(h > 0) || h > 24) return { erreur: 'Heures : entre 0 et 24.' };
      return { type: 'sav_heures', args: { savId: sv.id, heures: h, libelle: String(a.libelle || '').slice(0, 200), date: a.date || '' }, resume: 'Ajouter ' + h + ' h au SAV de ' + qui + '.' };
    }
    if (nom === 'proposer_sav_materiel') {
      if (!String(a.libelle || '').trim()) return { erreur: 'Indiquez le matériel.' };
      return { type: 'sav_materiel', args: { savId: sv.id, libelle: String(a.libelle).trim().slice(0, 200), quantite: String(a.quantite || '1'), montant: a.montant === undefined ? '' : a.montant },
        resume: 'Noter du matériel (' + String(a.libelle).trim() + ') sur le SAV de ' + qui + '.' };
    }
    const champs = {}, lib = [];
    if (a.responsable !== undefined) {
      const r = String(a.responsable || '').toLowerCase().trim();
      const u = !r ? null : all_('Utilisateurs').filter(function (x) { return x.actif !== 'non' && (x.email === r || String(x.nom || '').toLowerCase().indexOf(r) >= 0); })[0];
      if (r && !u) return { erreur: 'Responsable introuvable : indiquez le nom ou le mail d\'une personne de l\'équipe.' };
      champs.responsable = u ? u.email : ''; lib.push('responsable ' + (u ? (u.nom || u.email) : 'aucun'));
    }
    if (a.dossierId !== undefined && a.dossierId !== '' && !trouver_('Dossiers', 'id', String(a.dossierId))) return { erreur: 'Dossier introuvable.' };
    ['statut', 'urgence', 'garantie', 'datePrevue', 'noteFin', 'description', 'facturation', 'dossierId', 'clientNom', 'clientTel', 'clientAdresse'].forEach(function (k) {
      if (a[k] !== undefined) { champs[k] = String(a[k]); lib.push(k === 'statut' ? 'statut « ' + (LIB_STATUT_SAV[a[k]] || a[k]) + ' »' : k === 'urgence' ? 'urgence ' + a[k] : k === 'garantie' ? 'garantie ' + (a[k] || 'à voir') : k === 'datePrevue' ? 'intervention le ' + a[k] : k === 'noteFin' ? 'note' : k === 'facturation' ? (a[k] === 'a_facturer' ? 'À FACTURER' : a[k] === 'facture' ? 'facturé' : 'rien à facturer') : k === 'dossierId' ? 'rattaché au chantier ' + nomDossier(a[k]) : k === 'description' ? 'description' : 'coordonnées client'); }
    });
    if (!lib.length) return { erreur: 'Rien à modifier.' };
    if (champs.statut && !LIB_STATUT_SAV[champs.statut]) return { erreur: 'Statut inconnu.' };
    return { type: 'sav_modif', args: Object.assign({ savId: sv.id }, champs), resume: 'Modifier le SAV de ' + qui + ' : ' + lib.join(', ') + '.' };
  }
  if (nom === 'proposer_dossier') {
    const client = String(a.clientNom || '').trim();
    if (!client) return { erreur: 'Il faut le nom du client.' };
    if (a.dateRdv && !/^\d{4}-\d{2}-\d{2}$/.test(String(a.dateRdv))) return { erreur: 'Date au format AAAA-MM-JJ.' };
    const valide = a.devisValide === true || a.devisValide === 'true';
    const h = Number(a.heuresPrevues) || 0;
    const args = { clientNom: client.slice(0, 120), chantier: String(a.chantier || '').trim().slice(0, 120), lieu: String(a.lieu || '').trim().slice(0, 300),
      notes: String(a.notes || '').trim().slice(0, 3000), dateRdv: a.dateRdv ? String(a.dateRdv) : '', numDevis: String(a.numDevis || '').trim().slice(0, 60),
      devisValide: valide, numCommande: String(a.numCommande || '').trim().slice(0, 60), heuresPrevues: h > 0 && h < 10000 ? h : 0 };
    // Un dossier ouvert au même nom de client : on le signale dans l'aperçu
    const cle = normaliser_(client);
    const proches = all_('Dossiers').filter(function (x) { return ['refuse', 'facture'].indexOf(x.etape) < 0 && !x.dateCloture && normaliser_(x.client).indexOf(cle) >= 0; }).slice(0, 3);
    const ou = valide ? 'directement en chantier (Devis validé' + (args.numCommande ? ', commande ' + args.numCommande : '') + ')' : (args.numDevis ? 'dans « Devis envoyé » (devis ' + args.numDevis + ')' : 'dans « Devis à faire »');
    return { type: 'dossier', args: args,
      resume: 'Créer le dossier ' + (args.chantier || client) + (args.chantier ? ' (' + client + ')' : '') + ', ' + ou + '.',
      apercu: [args.lieu ? 'Lieu : ' + args.lieu : '', args.notes, args.heuresPrevues ? 'Temps prévu : ' + args.heuresPrevues + ' h' : '',
        proches.length ? 'Attention, dossier(s) déjà ouvert(s) pour ce client : ' + proches.map(function (x) { return x.chantier || x.client; }).join(', ') : ''].filter(Boolean).join('\n').slice(0, 600) };
  }
  if (nom === 'proposer_sav') {
    const n = nomDossier(a.dossierId);
    if (!n && !String(a.clientNom || '').trim()) return { erreur: 'Il faut un dossier ou un nom de client.' };
    const urg = ['bloquant', 'genant', 'cosmetique'].indexOf(a.urgence) >= 0 ? a.urgence : 'genant';
    return { type: 'sav', args: { dossierId: n ? String(a.dossierId) : '', clientNom: n ? '' : String(a.clientNom).trim(), description: String(a.description || '').trim().slice(0, 3000), urgence: urg },
      resume: 'Créer un SAV (' + ({ bloquant: 'urgent', genant: 'gênant', cosmetique: 'détail' }[urg]) + ') pour ' + (n || a.clientNom) + '.', apercu: String(a.description || '').slice(0, 400) };
  }
  return { erreur: 'Outil inconnu.' };
}

/* ---- Choix de l'IA : Claude (Anthropic), ChatGPT (OpenAI) ou Gemini (Google). Une seule clé active à la fois. ---- */
const IA_FOURNISSEURS = {
  claude: { nom: 'Claude (Anthropic)', console: 'console.anthropic.com', modele: ASSISTANT_MODELE },
  openai: { nom: 'ChatGPT (OpenAI)', console: 'platform.openai.com', modele: 'gpt-5-mini' },
  gemini: { nom: 'Gemini (Google)', console: 'aistudio.google.com', modele: 'gemini-2.5-flash' }
};

/** IA en service : { fournisseur, cle, modele } (cle vide = assistant pas activé) */
function iaConfig_() {
  const props = PropertiesService.getScriptProperties();
  let f = props.getProperty('IA_FOURNISSEUR') || '';
  let cle = props.getProperty('IA_CLE') || '';
  // Installations d'avant le choix de l'IA : la clé Claude reste valable
  if (!cle && props.getProperty('CLAUDE_CLE')) { f = 'claude'; cle = props.getProperty('CLAUDE_CLE'); }
  if (!IA_FOURNISSEURS[f]) f = 'claude';
  return { fournisseur: f, cle: cle, modele: props.getProperty('IA_MODELE') || IA_FOURNISSEURS[f].modele };
}

/** Ce que les écrans peuvent savoir de l'IA (jamais la clé) */
function iaPublic_() {
  const c = iaConfig_();
  return { actif: !!c.cle, fournisseur: c.fournisseur, modele: c.modele,
    fournisseurs: Object.keys(IA_FOURNISSEURS).map(function (k) { return { cle: k, nom: IA_FOURNISSEURS[k].nom, console: IA_FOURNISSEURS[k].console, modele: IA_FOURNISSEURS[k].modele }; }) };
}

/** Schéma des outils au format accepté par Gemini (sous-ensemble d'OpenAPI) */
function schemaGemini_(sc) {
  if (!sc || typeof sc !== 'object') return sc;
  const o = {};
  Object.keys(sc).forEach(function (k) {
    if (['minimum', 'maximum', 'additionalProperties'].indexOf(k) >= 0) return;
    if (k === 'properties') { o.properties = {}; Object.keys(sc.properties).forEach(function (p) { o.properties[p] = schemaGemini_(sc.properties[p]); }); }
    else if (k === 'items') o.items = schemaGemini_(sc.items);
    else if (k === 'enum') o.enum = sc.enum.filter(function (x) { return x !== ''; });
    else o[k] = sc[k];
  });
  if (o.enum && !o.enum.length) delete o.enum;
  // Gemini refuse un objet sans propriétés décrites : on le passe en texte JSON
  if (o.type === 'object' && (!o.properties || !Object.keys(o.properties).length)) return { type: 'string', description: (o.description ? o.description + ' ' : '') + '(objet JSON écrit en texte)' };
  return o;
}

function iaErreurHttp_(nomIa, code, texte) {
  Logger.log('Assistant : HTTP ' + code + ' ' + String(texte).slice(0, 300));
  if (code === 401 || code === 403) return erreur_("La clé " + nomIa + " est refusée : remettez-la dans l'assistant (« Changer d'IA ou de clé »).");
  if (code === 429) return erreur_(/quota|billing|credit|insufficient/i.test(texte) ? "Le crédit du compte " + nomIa + " est épuisé : rechargez-le sur sa console." : "L'assistant est très sollicité, réessayez dans une minute.");
  if (code === 400 && /credit|balance|billing|quota/i.test(texte)) return erreur_("Le crédit du compte " + nomIa + " est épuisé : rechargez-le sur sa console.");
  if (code === 404 || (code === 400 && /model/i.test(texte))) return erreur_("Le modèle demandé n'existe pas chez " + nomIa + " : videz le champ « Modèle » dans les réglages de l'assistant.");
  return erreur_("L'assistant n'a pas pu répondre (code " + code + ").");
}

function iaAppel_(url, options) {
  options.method = 'post'; options.contentType = 'application/json'; options.muteHttpExceptions = true;
  const rep = UrlFetchApp.fetch(url, options);
  let out; try { out = JSON.parse(rep.getContentText()); } catch (e) { out = {}; }
  return { code: rep.getResponseCode(), texte: rep.getContentText(), out: out };
}

/** Exécute un outil demandé par l'IA : lecture, action faite tout de suite, ou suppression proposée (clic de l'administrateur) */
function iaOutil_(nom, args, propositions, user, faits) {
  try {
    if (nom === 'lire_donnees') return iaLire_(args || {});
    let p;
    if (nom === 'faire_action') p = iaPreparer_(args || {});
    else if (String(nom).indexOf('proposer_') === 0) {
      p = assistantProposition_(nom, args || {});
      if (!p.erreur && p.type === 'sav_suppr') p.suppression = true;
    } else return assistantExecuter_(nom, args || {});
    if (p.erreur) return { erreur: p.erreur };
    if (p.suppression) {
      p.id = 'P' + (propositions.length + 1); propositions.push(p);
      return { ok: true, note: "Suppression proposée : l'administrateur doit cliquer sur Valider. Ne dis pas que c'est fait." };
    }
    const r = assistantAppliquer_(p, user);
    log_((p.args && (p.args.dossierId || (p.args.donnees && (p.args.donnees.dossierId || p.args.donnees.id)))) || (r && r.dossierId) || '', user, 'Assistant IA', String(p.resume).slice(0, 120));
    faits.push(p.resume);
    return { ok: true, fait: p.resume, resultat: r };
  } catch (e) { return { erreur: String(e.message || e) }; }
}

/** Une conversation : messages = [{role:'user'|'assistant', content:'texte'}] */
function assistant_(d, user) {
  adminSeul_(user);
  const ia = iaConfig_();
  if (!ia.cle) throw erreur_("L'assistant n'est pas encore activé : choisissez l'IA et collez sa clé.");
  const nomIa = IA_FOURNISSEURS[ia.fournisseur].nom.split(' (')[0];
  const hist = (d.messages || []).slice(-24).map(function (m) {
    return { role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 6000) };
  }).filter(function (m) { return m.content; });
  if (!hist.length || hist[hist.length - 1].role !== 'user') throw erreur_('Message vide.');
  while (hist[0].role !== 'user') hist.shift();

  // Garde-fou : nombre d'échanges par jour
  const props = PropertiesService.getScriptProperties(), auj = jour_(new Date());
  const cpt = String(props.getProperty('ASSISTANT_JOUR') || '').split('|');
  const n = cpt[0] === auj ? Number(cpt[1]) || 0 : 0;
  if (n >= ASSISTANT_LIMITE_JOUR) throw erreur_("Limite de " + ASSISTANT_LIMITE_JOUR + " échanges par jour atteinte. Elle repart demain.");
  props.setProperty('ASSISTANT_JOUR', auj + '|' + (n + 1));

  const systeme = assistantSysteme_();
  const propositions = [], faits = [];
  let texte = '';

  if (ia.fournisseur === 'claude') {
    const msgs = hist.slice();
    for (let tour = 0; tour < 7; tour++) {
      const r = iaAppel_('https://api.anthropic.com/v1/messages', {
        headers: { 'x-api-key': ia.cle, 'anthropic-version': '2023-06-01' },
        payload: JSON.stringify({ model: ia.modele, max_tokens: 1800, system: systeme, tools: ASSISTANT_OUTILS, messages: msgs })
      });
      if (r.code !== 200) throw iaErreurHttp_(nomIa, r.code, r.texte);
      const blocs = r.out.content || [];
      texte = blocs.filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('\n').trim();
      const appels = blocs.filter(function (b) { return b.type === 'tool_use'; });
      if (r.out.stop_reason !== 'tool_use' || !appels.length) break;
      msgs.push({ role: 'assistant', content: blocs });
      msgs.push({ role: 'user', content: appels.map(function (b) {
        return { type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(iaOutil_(b.name, b.input, propositions, user, faits)).slice(0, 12000) };
      }) });
    }
  } else if (ia.fournisseur === 'openai') {
    const outils = ASSISTANT_OUTILS.map(function (o) { return { type: 'function', 'function': { name: o.name, description: o.description, parameters: o.input_schema } }; });
    const msgs = [{ role: 'system', content: systeme }].concat(hist);
    for (let tour = 0; tour < 7; tour++) {
      const r = iaAppel_('https://api.openai.com/v1/chat/completions', {
        headers: { Authorization: 'Bearer ' + ia.cle },
        payload: JSON.stringify({ model: ia.modele, messages: msgs, tools: outils, max_completion_tokens: 4000 })
      });
      if (r.code !== 200) throw iaErreurHttp_(nomIa, r.code, r.texte);
      const m = ((r.out.choices || [])[0] || {}).message || {};
      texte = String(m.content || '').trim();
      const appels = m.tool_calls || [];
      if (!appels.length) break;
      msgs.push({ role: 'assistant', content: m.content || null, tool_calls: appels });
      appels.forEach(function (c) {
        let args = {};
        try { args = JSON.parse((c['function'] || {}).arguments || '{}'); } catch (e) { args = {}; }
        msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(iaOutil_((c['function'] || {}).name, args, propositions, user, faits)).slice(0, 12000) });
      });
    }
  } else {
    const decl = ASSISTANT_OUTILS.map(function (o) {
      const x = { name: o.name, description: o.description };
      if (o.input_schema && Object.keys(o.input_schema.properties || {}).length) x.parameters = schemaGemini_(o.input_schema);
      return x;
    });
    const contenus = hist.map(function (m) { return { role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }; });
    for (let tour = 0; tour < 7; tour++) {
      const r = iaAppel_('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(ia.modele) + ':generateContent', {
        headers: { 'x-goog-api-key': ia.cle },
        payload: JSON.stringify({ systemInstruction: { parts: [{ text: systeme }] }, contents: contenus, tools: [{ functionDeclarations: decl }],
          generationConfig: { maxOutputTokens: 4000 } })
      });
      if (r.code !== 200) throw iaErreurHttp_(nomIa, r.code, r.texte);
      const c = (((r.out.candidates || [])[0] || {}).content) || { role: 'model', parts: [] };
      const parts = c.parts || [];
      texte = parts.filter(function (x) { return x.text; }).map(function (x) { return x.text; }).join('\n').trim();
      const appels = parts.filter(function (x) { return x.functionCall; });
      if (!appels.length) break;
      contenus.push({ role: 'model', parts: parts });
      contenus.push({ role: 'user', parts: appels.map(function (x) {
        const res = iaOutil_(x.functionCall.name, x.functionCall.args || {}, propositions, user, faits);
        const brut = JSON.stringify(res);
        return { functionResponse: { name: x.functionCall.name, response: { resultat: brut.length > 12000 ? { texte: brut.slice(0, 12000) } : res } } };
      }) });
    }
  }
  return { texte: texte || (propositions.length ? 'Voici ce que je propose :' : (faits.length ? 'C\'est fait.' : 'Je n\'ai pas de réponse.')), propositions: propositions, faits: faits };
}

/** Enregistre (ou retire) l'IA et sa clé depuis l'appli : la clé n'est jamais renvoyée aux écrans */
function assistantCle_(d, user) {
  adminSeul_(user);
  const props = PropertiesService.getScriptProperties();
  if (d.retirer) {
    ['IA_CLE', 'IA_FOURNISSEUR', 'IA_MODELE', 'CLAUDE_CLE'].forEach(function (k) { props.deleteProperty(k); });
    log_('', user, 'Assistant', 'Clé retirée');
    return { ok: true };
  }
  const f = IA_FOURNISSEURS[d.fournisseur] ? d.fournisseur : 'claude';
  const actuel = iaConfig_();
  let cle = String(d.cle || '').trim();
  // Même IA et clé laissée vide : on garde la clé actuelle (changement de modèle seulement)
  if (!cle && actuel.cle && actuel.fournisseur === f) cle = actuel.cle;
  const nomIa = IA_FOURNISSEURS[f].nom.split(' (')[0];
  if (cle.length < 20 || /\s/.test(cle)) throw erreur_("Cette clé ne ressemble pas à une clé " + nomIa + " : copiez-la en entier, sans espace.");
  const modele = String(d.modele || '').trim() || IA_FOURNISSEURS[f].modele;
  let r;
  if (f === 'claude') {
    r = iaAppel_('https://api.anthropic.com/v1/messages', { headers: { 'x-api-key': cle, 'anthropic-version': '2023-06-01' },
      payload: JSON.stringify({ model: modele, max_tokens: 5, messages: [{ role: 'user', content: 'Bonjour' }] }) });
  } else if (f === 'openai') {
    r = iaAppel_('https://api.openai.com/v1/chat/completions', { headers: { Authorization: 'Bearer ' + cle },
      payload: JSON.stringify({ model: modele, max_completion_tokens: 20, messages: [{ role: 'user', content: 'Bonjour' }] }) });
  } else {
    r = iaAppel_('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(modele) + ':generateContent', { headers: { 'x-goog-api-key': cle },
      payload: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Bonjour' }] }], generationConfig: { maxOutputTokens: 5 } }) });
  }
  if (r.code !== 200) {
    if (r.code === 401 || r.code === 403 || (r.code === 400 && /api.?key|invalid.*key/i.test(r.texte))) throw erreur_("Cette clé est refusée par " + nomIa + ". Vérifiez qu'elle est copiée en entier.");
    throw iaErreurHttp_(nomIa, r.code, r.texte);
  }
  props.setProperty('IA_FOURNISSEUR', f);
  props.setProperty('IA_CLE', cle);
  if (modele !== IA_FOURNISSEURS[f].modele) props.setProperty('IA_MODELE', modele); else props.deleteProperty('IA_MODELE');
  props.deleteProperty('CLAUDE_CLE');
  log_('', user, 'Assistant', nomIa + ' branché' + (modele !== IA_FOURNISSEURS[f].modele ? ' (modèle ' + modele + ')' : ''));
  return { ok: true };
}

/* ==================================================================
 * CONNECTEUR CLAUDE.AI : un lien secret par administrateur
 * Le lien (…/api/mcp?k=JETON) se colle dans Claude.ai › Connecteurs. Le jeton n'est jamais
 * gardé en clair : seule son empreinte l'est. Chaque appel revérifie que la personne est
 * toujours administratrice active. Un lien se retire d'un clic.
 * ================================================================== */

const MCP_LIMITE_JOUR = 600;

function mcpHash_(jeton) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(jeton))
    .map(function (b) { return ((b < 0 ? b + 256 : b) + 256).toString(16).slice(1); }).join('');
}

function mcpLire_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('MCP_LIENS') || '[]'); } catch (e) { return []; }
}

function mcpEcrire_(liste) {
  PropertiesService.getScriptProperties().setProperty('MCP_LIENS', JSON.stringify(liste));
}

function mcpCreer_(d, user) {
  adminSeul_(user);
  const liens = mcpLire_().filter(function (l) { return l.email === user.email; });
  if (liens.length >= 5) throw erreur_('Vous avez déjà 5 liens : retirez-en un avant d\'en créer un autre.');
  const jeton = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const tous = mcpLire_();
  tous.push({ h: mcpHash_(jeton), email: user.email, nom: String(d.nom || 'Claude.ai').slice(0, 40), cree: horodatage_(new Date()) });
  mcpEcrire_(tous);
  log_('', user, 'Connecteur Claude', 'Lien créé');
  return { url: CONFIG.APP_URL + '/api/mcp?k=' + jeton };
}

function mcpListe_(user) {
  adminSeul_(user);
  return mcpLire_().map(function (l) { return { id: l.h.slice(0, 12), nom: l.nom, email: l.email, cree: l.cree }; });
}

function mcpRetirer_(d, user) {
  adminSeul_(user);
  const avant = mcpLire_();
  const apres = avant.filter(function (l) { return l.h.slice(0, 12) !== String(d.id || ''); });
  if (apres.length === avant.length) throw erreur_('Lien introuvable.');
  mcpEcrire_(apres);
  log_('', user, 'Connecteur Claude', 'Lien retiré');
  return { ok: true };
}

/** Appel venu du serveur de branchement : { mcpToken, outil, args } */
function mcpAppel_(req) {
  const jeton = String(req.mcpToken || '');
  if (jeton.length < 32) throw erreur_('Lien non valide.', 'ACCES_REFUSE');
  const h = mcpHash_(jeton);
  const lien = mcpLire_().filter(function (l) { return l.h === h; })[0];
  if (!lien) throw erreur_('Ce lien a été retiré ou n\'existe pas.', 'ACCES_REFUSE');
  const user = all_('Utilisateurs').filter(function (u) { return u.email === lien.email && u.actif !== 'non' && u.role === 'admin'; })[0];
  if (!user) throw erreur_('Ce compte n\'est plus administrateur.', 'ACCES_REFUSE');

  const props = PropertiesService.getScriptProperties(), auj = jour_(new Date());
  const cpt = String(props.getProperty('MCP_JOUR') || '').split('|');
  const n = cpt[0] === auj ? Number(cpt[1]) || 0 : 0;
  if (n >= MCP_LIMITE_JOUR) throw erreur_('Limite quotidienne atteinte (' + MCP_LIMITE_JOUR + ' appels). Elle repart demain.');
  props.setProperty('MCP_JOUR', auj + '|' + (n + 1));

  const outil = String(req.outil || ''), a = req.args || {};
  const lectures = ['situation', 'chercher_dossiers', 'lire_dossier', 'lister_sav'];
  if (lectures.indexOf(outil) >= 0) return assistantExecuter_(outil, a);
  if (outil === 'lire_donnees') return iaLire_(a);
  if (outil === 'faire_action') {
    const pa = iaPreparer_(a);
    if (pa.erreur) return { erreur: pa.erreur };
    if (pa.suppression) return { erreur: "Les suppressions se font dans l'appli (l'administrateur valide d'un clic, par exemple avec l'assistant de l'appli)." };
    const res = assistantAppliquer_(pa, user);
    log_((a.donnees && (a.donnees.dossierId || a.donnees.id)) || (res && res.dossierId) || '', user, 'Branchement IA', String(pa.resume).slice(0, 120));
    return { ok: true, fait: pa.resume, resultat: res };
  }
  const ecritures = { creer_dossier: 'proposer_dossier', noter_avancement: 'proposer_avancement', changer_etape: 'proposer_etape', ajouter_note: 'proposer_note', creer_sav: 'proposer_sav', modifier_sav: 'proposer_sav_modif', supprimer_sav: 'proposer_sav_suppression', ajouter_heures_sav: 'proposer_sav_heures', ajouter_materiel_sav: 'proposer_sav_materiel' };
  if (!ecritures[outil]) throw erreur_('Outil inconnu.');
  const p = assistantProposition_(ecritures[outil], a);
  if (p.erreur) return { erreur: p.erreur };
  assistantAppliquer_(p, user);
  log_(p.args.dossierId || '', user, 'Branchement IA', outil + (p.args.savId ? ' (SAV ' + p.args.savId + ')' : ''));
  const r = { ok: true, fait: p.resume.replace(/^Créer /, 'Créé : ') };
  if (p.apercu && /Attention/.test(p.apercu)) r.remarque = p.apercu.split('\n').filter(function (l) { return /Attention/.test(l); })[0];
  return r;
}


/* ==================================================================
 * L'IA A ACCÈS À TOUT : lecture de toutes les données, actions de l'appli
 * (les suppressions restent soumises au clic de l'administrateur ; jamais les clés ni les branchements)
 * ================================================================== */

/** Mode d'emploi des actions, pour l'IA */
function iaCatalogue_() {
  const l = function (o) { return Object.keys(o).map(function (k) { return k + ' : ' + o[k][0] + '. Champs : ' + o[k][1]; }); };
  return { actions: l(IA_ACTIONS), suppressions_a_valider: l(IA_SUPPRESSIONS), note: '* = obligatoire. Les identifiants se trouvent avec lire_donnees ou chercher_dossiers.' };
}

/** Lecture de n'importe quelle table de l'appli */
function iaLire_(a) {
  const table = String(a.table || '');
  if (table === 'actions') return iaCatalogue_();
  if (!SCHEMA[table]) return { erreur: 'Table inconnue. Tables : ' + Object.keys(SCHEMA).join(', ') + ', actions.' };
  let lignes = all_(table);
  if (table === 'Reglages') lignes = lignes.filter(function (r) { return IA_REGLAGES_SECRETS.indexOf(r.cle) < 0; });
  if (table === 'Dossiers') lignes = lignes.filter(function (x) { return x.demo !== 'oui'; });
  if (a.id) lignes = lignes.filter(function (x) { return String(x.id) === String(a.id) || String(x.cle) === String(a.id) || String(x.email) === String(a.id); });
  if (a.dossierId) lignes = lignes.filter(function (x) { return String(x.dossierId || x.id) === String(a.dossierId); });
  if (a.texte) {
    const mots = normaliser_(a.texte).split(/\s+/).filter(Boolean);
    lignes = lignes.filter(function (x) { const t = normaliser_(Object.keys(x).map(function (k) { return x[k]; }).join(' ')); return mots.every(function (m) { return t.indexOf(m) >= 0; }); });
  }
  if (a.champ && a.valeur !== undefined) lignes = lignes.filter(function (x) { return String(x[a.champ]) === String(a.valeur); });
  const total = lignes.length;
  const limite = Math.max(1, Math.min(200, Number(a.limite) || 50));
  // Les plus récents d'abord quand la table a une date
  const cleDate = ['date', 'majLe', 'creeLe', 'dateDemande'].filter(function (k) { return SCHEMA[table].indexOf(k) >= 0; })[0];
  if (cleDate) lignes = lignes.slice().sort(function (x, y) { return String(y[cleDate]).localeCompare(String(x[cleDate])); });
  // On allège : pas de colonnes vides, textes longs coupés
  const sortie = lignes.slice(0, limite).map(function (x) {
    const o = {};
    Object.keys(x).forEach(function (k) { const v = x[k]; if (v !== '' && v !== null && v !== undefined) o[k] = typeof v === 'string' && v.length > 1500 ? v.slice(0, 1500) + '…' : v; });
    return o;
  });
  return { table: table, total: total, montres: sortie.length, colonnes: SCHEMA[table], lignes: sortie };
}

/** Prépare une action demandée par l'IA (vérifie qu'elle est permise) */
function iaPreparer_(a) {
  const action = String(a.action || '');
  let donnees = a.donnees;
  if (typeof donnees === 'string') { try { donnees = JSON.parse(donnees); } catch (e) { return { erreur: 'Les données doivent être un objet JSON valide.' }; } }
  if (!donnees || typeof donnees !== 'object') donnees = {};
  const sup = IA_SUPPRESSIONS[action];
  const info = IA_ACTIONS[action] || sup;
  if (!info) return { erreur: "Action non permise : " + action + ". Liste : lire_donnees avec table « actions »." };
  if (action === 'reglages' && Object.keys(donnees.champs || {}).some(function (k) { return IA_REGLAGES_SECRETS.indexOf(k) >= 0; })) return { erreur: 'Ce réglage est réservé à l\'administrateur.' };
  // Résumé lisible : « Changer l'étape – Carou Ossages → Chantier en cours »
  const idDos = donnees.dossierId || (/^D/.test(String(donnees.id || '')) ? donnees.id : '');
  const dos = idDos ? trouver_('Dossiers', 'id', String(idDos)) : null;
  const cible = action === 'envoyerMail' ? donnees.a : dos ? (dos.chantier || dos.client) : (donnees.email || donnees.id || donnees.savId || '');
  const libelle = info[0].split(/ \(|:|,| –/)[0].trim();
  return { type: 'action', suppression: !!sup, args: { action: action, donnees: donnees },
    resume: libelle + (cible ? ' – ' + cible : '') + (action === 'etape' && ETAPES[donnees.etape] ? ' → ' + ETAPES[donnees.etape] : '') +
      (action === 'reponseClient' && donnees.type ? ' → ' + ({ valide: 'devis validé', refuse: 'devis refusé', report: 'relance reportée' }[donnees.type] || donnees.type) : '') +
      (donnees.motif ? ' (motif : ' + donnees.motif + ')' : '') + '.',
    apercu: JSON.stringify(donnees).slice(0, 400) };
}

/** Exécute une action de l'appli au nom de l'administrateur */
function iaExecuterAction_(action, d, user) {
  if (action === 'etape') { changerEtape_(d.id, d.etape, user, 'Assistant IA' + (d.note ? ' : ' + d.note : '')); return { ok: true }; }
  if (action === 'reglages') {
    const champs = Object.assign({}, d.champs || {});
    IA_REGLAGES_SECRETS.forEach(function (k) { delete champs[k]; });
    enregistrerReglages_(champs); return { ok: true };
  }
  if (action === 'utilisateur') {
    const email = String(d.email || '').toLowerCase().trim();
    if (!/@/.test(email)) throw erreur_('Adresse mail invalide.');
    const liste = all_('Utilisateurs').map(function (u) { return Object.assign({}, u); });
    let u = liste.filter(function (x) { return String(x.email).toLowerCase() === email; })[0];
    if (!u) { u = { email: email, role: 'technicien', actif: 'oui' }; liste.push(u); }
    ['nom', 'role', 'actif', 'telephone', 'sms', 'chantiers'].forEach(function (k) { if (d[k] !== undefined) u[k] = String(d[k]); });
    enregistrerUtilisateurs_(liste); return { ok: true };
  }
  if (action === 'envoyerMail') {
    const a = String(d.a || '').trim();
    if (!a || !/@/.test(a)) throw erreur_('Indiquez l\'adresse du destinataire.');
    if (!String(d.objet || '').trim() || !String(d.texte || '').trim()) throw erreur_('Il faut un objet et un texte.');
    const dos = d.dossierId ? trouver_('Dossiers', 'id', String(d.dossierId)) : null;
    const vars = dos ? varsDossier_(dos) : { lien: CONFIG.APP_URL, _id: '' };
    envoyer_({ cle: 'ia_mail', active: 'oui', destinataires: a, copieTechniciens: 'non', sms: 'non', push: 'non',
      objet: String(d.objet), texte: String(d.texte) }, vars);
    if (dos) log_(dos.id, user, 'Mail envoyé', String(d.objet).slice(0, 80));
    return { ok: true, envoyeA: destinataires_({ destinataires: a }, vars) };
  }
  if (action === 'chercherAgenda') return chercherAgenda_(d);
  return router_(action, d, user) || { ok: true };
}

/** Exécute une proposition validée d'un clic (mêmes fonctions que le reste de l'appli) */
function assistantAppliquer_(d, user) {
  adminSeul_(user);
  const a = d.args || {};
  if (d.type === 'avancement') { avancement_({ id: a.dossierId, pct: a.pct }, user); return { ok: true }; }
  if (d.type === 'etape') {
    if (ASSISTANT_ETAPES_OK.indexOf(a.etape) < 0) throw erreur_('Étape non autorisée.');
    changerEtape_(a.dossierId, a.etape, user, 'Assistant' + (a.note ? ' : ' + a.note : '')); return { ok: true };
  }
  if (d.type === 'note') { commentaire_({ id: a.dossierId, texte: a.texte }, user); return { ok: true }; }
  if (d.type === 'sav_modif') { const p = Object.assign({}, a); p.id = a.savId; delete p.savId; savModifier_(p, user); return { ok: true }; }
  if (d.type === 'sav_suppr') { savSupprimer_({ id: a.savId }, user); return { ok: true }; }
  if (d.type === 'sav_heures') { savLigne_({ savId: a.savId, genre: 'temps', heures: a.heures, libelle: a.libelle, date: a.date }, user); return { ok: true }; }
  if (d.type === 'sav_materiel') { savLigne_({ savId: a.savId, genre: 'materiel', libelle: a.libelle, quantite: a.quantite, montant: a.montant }, user); return { ok: true }; }
  if (d.type === 'action') { const r = iaExecuterAction_(a.action, a.donnees || {}, user); return r && typeof r === 'object' && !Array.isArray(r) && !r.dossiers ? r : { ok: true }; }
  if (d.type === 'dossier') {
    const id = creerDossier_({ client: a.clientNom, lieu: a.lieu, notes: a.notes, dateRdv: a.dateRdv, numDevis: a.numDevis }, user);
    if (a.chantier) majDossier_(id, { chantier: a.chantier });
    if (a.devisValide) {
      if (!a.numDevis) majDossier_(id, { etape: 'devis_envoye', dateDevis: jour_(new Date()) });
      reponseClient_({ id: id, type: 'valide', numCommande: a.numCommande, tempsValeur: a.heuresPrevues || '', tempsUnite: 'heure' }, user);
    }
    return { ok: true, dossierId: id };
  }
  if (d.type === 'sav') { return savCreer_({ dossierId: a.dossierId, clientNom: a.clientNom, description: a.description, urgence: a.urgence }, user); }
  throw erreur_('Action inconnue.');
}

function avancement_(d, user) {
  const dos = dossierOuErreur_(d.id);
  const pct = Math.max(0, Math.min(100, Math.round(Number(d.pct) || 0)));
  const patch = { avancement: String(pct) };
  if (pct > 0 && ['commande', 'materiel', 'planifie'].indexOf(dos.etape) >= 0) patch.etape = 'en_cours';
  majDossier_(d.id, patch);
  log_(d.id, user, 'Avancement', pct + ' %');
}

function commentaire_(d, user) {
  const dos = dossierOuErreur_(d.id);
  if (!d.texte || !String(d.texte).trim()) throw erreur_('Le commentaire est vide.');
  insert_('Commentaires', {
    id: nouvelId_('M'), dossierId: d.id, date: horodatageSec_(new Date()), auteur: user.nom || user.email,
    auteurEmail: user.email, texte: String(d.texte).trim(), photo: '', demo: dos.demo
  });
  log_(d.id, user, 'Message', String(d.texte).slice(0, 80));
  marquerLu_(user.email, d.id);
  notifierMessage_(dos, user, String(d.texte).trim());
}

function demandeFactureInter_(d, user) {
  const dos = dossierOuErreur_(d.id);
  const pct = Math.round(Number(d.pct) || 0);
  if (pct <= 0 || pct >= 100) throw erreur_('Indiquez un pourcentage entre 1 et 99.');
  const id = nouvelId_('F');
  insert_('Factures', {
    id: id, dossierId: d.id, type: 'intermediaire', pourcentage: String(pct), commentaire: d.commentaire || '',
    dateDemande: jour_(new Date()), demandePar: user.nom || user.email, faite: 'non', dateFaite: '', demo: dos.demo
  });
  log_(d.id, user, 'Facture intermédiaire demandée', pct + ' %' + (d.commentaire ? ' – ' + d.commentaire : ''));
  const vars = varsDossier_(dos);
  vars.pourcentage = String(pct);
  vars.commentaire = d.commentaire || '';
  envoyerMaintenant_('facture_inter', vars, d.id, 'facture_inter|' + id);
}

function chantierTermine_(d, user) {
  const dos = dossierOuErreur_(d.id);
  if (d.pvStatut && ['sans_reserves', 'avec_reserves'].indexOf(d.pvStatut) < 0) {
    throw erreur_('Indiquez si le PV est sans réserves ou avec réserves.');
  }
  const today = jour_(new Date());
  majDossier_(d.id, { etape: 'termine', avancement: '100', dateFinChantier: today });
  const existe = all_('Factures').some(function (f) { return f.dossierId === d.id && f.type === 'finale'; });
  if (!existe) {
    insert_('Factures', {
      id: nouvelId_('F'), dossierId: d.id, type: 'finale', pourcentage: '100', commentaire: d.commentaire || '',
      dateDemande: today, demandePar: user.nom || user.email, faite: 'non', dateFaite: '', demo: dos.demo
    });
  }
  log_(d.id, user, 'Chantier terminé', d.commentaire || '');
  if (d.pvStatut) enregistrerPV_(d, user);
  envoyerMaintenant_('a_facturer', varsDossier_(trouver_('Dossiers', 'id', d.id)), d.id, 'a_facturer|' + d.id);
}

/** SAV sous garantie : pas de facture, le dossier est classé */
function sansFacture_(d, user) {
  const f = trouver_('Factures', 'id', d.factureId);
  if (!f) throw erreur_('Facture introuvable.');
  const today = jour_(new Date());
  update_('Factures', 'id', f.id, { faite: 'sans', dateFaite: today, commentaire: (f.commentaire ? f.commentaire + ' · ' : '') + 'Sans facture' + (d.motif ? ' : ' + d.motif : '') });
  majDossier_(f.dossierId, { etape: 'facture', factureFaite: 'sans', dateCloture: today });
  log_(f.dossierId, user, 'SAV sans facture', d.motif || 'Sous garantie');
}

function factureFaite_(d, user) {
  const f = trouver_('Factures', 'id', d.factureId);
  if (!f) throw erreur_('Facture introuvable.');
  const today = jour_(new Date());
  update_('Factures', 'id', f.id, { faite: 'oui', dateFaite: today });
  if (f.type === 'finale' || f.type === 'sav') {
    majDossier_(f.dossierId, { etape: 'facture', factureFaite: 'oui', dateCloture: today });
    log_(f.dossierId, user, 'Facture finale faite', 'Dossier clos');
  } else {
    log_(f.dossierId, user, 'Facture intermédiaire faite', f.pourcentage + ' %');
  }
}

/* ==================================================================
 * 4 ter. RÉCEPTION DU MATÉRIEL (une réception par commande fournisseur)
 * ================================================================== */

const LIB_RECEPTION = {
  '': 'pas encore réceptionné',
  conforme: 'conforme',
  non_conforme: 'non conforme, en attente de traitement',
  partielle: 'reçu en partie'
};

/**
 * Enregistre la réception d'une commande.
 * statut : conforme (commande close) | non_conforme (remise en attente de traitement) | partielle (reste à livrer)
 */
function receptionCommande_(d, user) {
  const c = trouver_('Commandes', 'id', d.id);
  if (!c) throw erreur_('Commande introuvable.');
  const statut = String(d.statut || '');
  if (['conforme', 'non_conforme', 'partielle'].indexOf(statut) < 0) {
    throw erreur_('Indiquez si la livraison est conforme, non conforme ou partielle.');
  }
  const today = jour_(new Date());
  const patch = {
    receptionStatut: statut,
    dateReception: d.dateReception || today,
    receptionPar: d.receptionPar || user.nom || user.email,
    numBL: d.numBL || '',
    receptionCommentaire: d.commentaire || ''
  };
  if (statut === 'partielle') {
    if (!d.nouvelleDate) throw erreur_('Indiquez la date de livraison prévue pour le reste.');
    patch.dateLivraison = d.nouvelleDate;
  }
  update_('Commandes', 'id', c.id, patch);

  if (statut === 'partielle') {
    // Le reste est attendu à la nouvelle date : les rappels repartent de là
    resetRelance_('livraison|' + c.id);
    resetRelance_('reception|' + c.id);
  } else if (statut === 'non_conforme') {
    // La relance « réception » reprendra au rythme choisi, pas dans l'heure
    marquerRelance_('reception|' + c.id, today);
  }

  const note = c.fournisseur + (patch.numBL ? ' – BL ' + patch.numBL : '') +
    (statut === 'partielle' ? ' – reste attendu le ' + formatFr_(patch.dateLivraison) : '') +
    (patch.receptionCommentaire ? ' – ' + patch.receptionCommentaire : '');
  log_(c.dossierId, user, 'Réception : ' + LIB_RECEPTION[statut], note);

  if (statut === 'non_conforme') {
    const dos = trouver_('Dossiers', 'id', c.dossierId);
    const vars = varsDossier_(dos, trouver_('Commandes', 'id', c.id));
    vars.commentaire = patch.receptionCommentaire;
    envoyerMaintenant_('reception_nc', vars, dos.id);
  }
}

/** Annule une réception saisie par erreur : la commande redevient « à réceptionner » */
function annulerReception_(d, user) {
  const c = trouver_('Commandes', 'id', d.id);
  if (!c) throw erreur_('Commande introuvable.');
  const motif = motifObligatoire_(d);
  update_('Commandes', 'id', c.id, {
    receptionStatut: '', dateReception: '', receptionPar: '', numBL: '', receptionCommentaire: ''
  });
  marquerRelance_('reception|' + c.id, jour_(new Date()));
  log_(c.dossierId, user, 'Réception annulée', c.fournisseur + ' – ' + motif);
}

/* ==================================================================
 * 4 quater. PV DE RÉCEPTION DU CHANTIER
 * ================================================================== */

const LIB_PV = { '': 'pas encore de PV', sans_reserves: 'sans réserves', avec_reserves: 'avec réserves', refusee: 'réception refusée' };

/** Documents du PV (et photos des réserves) d'un dossier */
function documentsPV_(dossierId) {
  return all_('Documents').filter(function (x) { return x.dossierId === dossierId && (x.type === 'pv' || x.type === 'reserve'); });
}

/**
 * Enregistre le PV : sans réserves ou avec réserves (les fichiers sont envoyés juste avant par « envoyerFichier »).
 * Avec réserves : mail immédiat (PV et photos joints).
 */
function enregistrerPV_(d, user) {
  const dos = dossierOuErreur_(d.id);
  const statut = String(d.pvStatut || '');
  if (['sans_reserves', 'avec_reserves'].indexOf(statut) < 0) throw erreur_('Indiquez si le PV est sans réserves ou avec réserves.');
  const reserves = String(d.reserves || '').trim();
  majDossier_(dos.id, { pvStatut: statut, pvReserves: statut === 'avec_reserves' ? reserves : '', pvDate: jour_(new Date()) });
  log_(dos.id, user, 'PV de réception ' + LIB_PV[statut], reserves);
  if (statut === 'avec_reserves' && reserves) rafDepuisReserves_(dos, reserves, user);
  if (statut === 'avec_reserves' && !d.sansMail) {
    const vars = varsDossier_(trouver_('Dossiers', 'id', dos.id));
    envoyerMaintenant_('pv_reserves', vars, dos.id);
  }
}

/* ==================================================================
 * TRAVAUX SUPPLÉMENTAIRES, RESTE À FAIRE, PV SIGNÉ SUR PLACE
 * ================================================================== */

/** Un technicien (ou l'administrateur) signale des travaux supplémentaires : un mail part à l'administrateur */
function tsCreer_(d, user) {
  const dos = dossierOuErreur_(d.dossierId);
  if (!estAdmin_(user) && !estChantier_(dos)) throw erreur_('Ce dossier n\'est pas encore un chantier.');
  const description = String(d.description || '').trim();
  if (!description) throw erreur_('Décrivez les travaux supplémentaires.');
  let estimation = '';
  if (d.estimation !== undefined && String(d.estimation).trim() !== '') {
    const n = Number(String(d.estimation).replace(',', '.'));
    if (isNaN(n) || n < 0) throw erreur_('Estimation invalide.');
    estimation = String(Math.round(n * 100) / 100);
  }
  const demandeur = String(d.demandeur || '').trim();
  if (!demandeur) throw erreur_('Indiquez le nom de la personne qui demande ces travaux.');
  const m = /^data:image\/png;base64,([A-Za-z0-9+\/=]+)$/.exec(String(d.signature || ''));
  if (!m || m[1].length > 400000) throw erreur_('La signature du demandeur est nécessaire.');
  const id = nouvelId_('TS');
  let signatureId = '';
  if (dos.demo !== 'oui') {
    const blob = Utilities.newBlob(Utilities.base64Decode(m[1]), 'image/png', 'Signature demande travaux supplémentaires ' + id + '.png');
    signatureId = dossierDrive_(dos).createFile(blob).getId();
  }
  insert_('TravauxSupp', {
    id: id, dossierId: dos.id, description: description, estimation: estimation, statut: 'demande',
    demandePar: user.nom || user.email, demandeEmail: user.email, dateDemande: jour_(new Date()),
    decisionPar: '', dateDecision: '', motif: '', photos: '[]', creeLe: horodatage_(new Date()), demo: dos.demo, demandeur: demandeur, signature: signatureId
  });
  log_(dos.id, user, 'Travaux supplémentaires demandés par ' + demandeur + ' (signé)', description.slice(0, 120));
  const vars = varsDossier_(dos);
  vars.demande_par = user.nom || user.email;
  vars.description_ts = description + '\n\nDemandé et signé par : ' + demandeur;
  vars.estimation_ts = estimation ? estimation.replace('.', ',') + ' € HT' : 'non estimée';
  envoyerMaintenant_('ts_demande', vars, dos.id, 'ts_demande|' + id);
  return id;
}

/** L'administrateur accepte ou refuse (d.id, d.decision = accepte | refuse, d.motif) ; un message part dans la discussion du chantier */
function tsDecider_(d, user) {
  if (!estAdmin_(user)) throw erreur_('Seul un administrateur décide des travaux supplémentaires.');
  const ts = trouver_('TravauxSupp', 'id', d.id);
  if (!ts) throw erreur_('Demande introuvable.');
  if (['accepte', 'refuse'].indexOf(d.decision) < 0) throw erreur_('Décision inconnue.');
  const motif = String(d.motif || '').trim();
  if (d.decision === 'refuse' && !motif) throw erreur_('Indiquez le motif du refus.');
  update_('TravauxSupp', 'id', ts.id, { statut: d.decision, decisionPar: user.nom || user.email, dateDecision: jour_(new Date()), motif: motif });
  const dos = dossierOuErreur_(ts.dossierId);
  log_(dos.id, user, d.decision === 'accepte' ? 'Travaux supplémentaires acceptés' : 'Travaux supplémentaires refusés', ts.description.slice(0, 100) + (motif ? ' · ' + motif : ''));
  const texte = (d.decision === 'accepte' ? '✅ Travaux supplémentaires acceptés : ' : '❌ Travaux supplémentaires refusés : ') + ts.description.slice(0, 160) + (motif ? '\nMotif : ' + motif : '');
  insert_('Commentaires', {
    id: nouvelId_('M'), dossierId: dos.id, date: horodatageSec_(new Date()), auteur: user.nom || user.email,
    auteurEmail: user.email, texte: texte, photo: '', fichier: '', nomFichier: '', mime: '', demo: dos.demo
  });
  try { notifierMessage_(dos, user, texte); } catch (e) { Logger.log('Notification : ' + e); }
}

/** Ajoute un ou plusieurs éléments au « reste à faire » (une ligne = un élément) */
function rafAjouter_(d, user) {
  const dos = dossierOuErreur_(d.dossierId);
  if (!estAdmin_(user) && !estChantier_(dos)) throw erreur_('Ce dossier n\'est pas encore un chantier.');
  const lignes = String(d.libelle || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
  if (!lignes.length) throw erreur_('Écrivez ce qui reste à faire.');
  lignes.forEach(function (l) {
    insert_('ResteAFaire', { id: nouvelId_('R'), dossierId: dos.id, libelle: l.slice(0, 300), source: 'saisie', fait: '', faitPar: '', faitLe: '',
      creePar: user.nom || user.email, creeLe: horodatage_(new Date()), demo: dos.demo });
  });
  if (dos.rafValide === 'oui') majDossier_(dos.id, { rafValide: '', rafValideLe: '', rafValidePar: '' });
  log_(dos.id, user, 'Reste à faire ajouté', lignes.join(' · ').slice(0, 150));
}

/** Les réserves du PV deviennent des éléments du reste à faire */
function rafDepuisReserves_(dos, reserves, user) {
  const existants = all_('ResteAFaire').filter(function (x) { return x.dossierId === dos.id; }).map(function (x) { return x.libelle; });
  let ajoute = false;
  String(reserves).split('\n').map(function (x) { return x.replace(/^[-•*\s]+/, '').trim(); }).filter(Boolean).forEach(function (l) {
    if (existants.indexOf(l.slice(0, 300)) >= 0) return;
    insert_('ResteAFaire', { id: nouvelId_('R'), dossierId: dos.id, libelle: l.slice(0, 300), source: 'pv', fait: '', faitPar: '', faitLe: '',
      creePar: user.nom || user.email, creeLe: horodatage_(new Date()), demo: dos.demo });
    ajoute = true;
  });
  if (ajoute && dos.rafValide === 'oui') majDossier_(dos.id, { rafValide: '', rafValideLe: '', rafValidePar: '' });
}

/** Coche ou décoche un élément du reste à faire (d.id, d.fait = oui | non) */
function rafCocher_(d, user) {
  const r = trouver_('ResteAFaire', 'id', d.id);
  if (!r) throw erreur_('Élément introuvable.');
  const dos = dossierOuErreur_(r.dossierId);
  if (!estAdmin_(user) && !estChantier_(dos)) throw erreur_('Ce dossier n\'est pas encore un chantier.');
  const fait = d.fait === 'oui';
  update_('ResteAFaire', 'id', r.id, { fait: fait ? 'oui' : '', faitPar: fait ? (user.nom || user.email) : '', faitLe: fait ? jour_(new Date()) : '' });
  if (!fait && dos.rafValide === 'oui') majDossier_(dos.id, { rafValide: '', rafValideLe: '', rafValidePar: '' });
  log_(dos.id, user, fait ? 'Reste à faire : fait' : 'Reste à faire : à refaire', r.libelle.slice(0, 120));
}

function rafSupprimer_(d, user) {
  const r = trouver_('ResteAFaire', 'id', d.id);
  if (!r) throw erreur_('Élément introuvable.');
  if (!estAdmin_(user) && r.creePar !== (user.nom || user.email)) throw erreur_('Vous ne pouvez retirer que ce que vous avez ajouté.');
  delete_('ResteAFaire', 'id', r.id);
  log_(r.dossierId, user, 'Reste à faire retiré', r.libelle.slice(0, 120));
}

/** L'administrateur valide la fin du chantier une fois tout le reste à faire coché */
function rafValider_(d, user) {
  if (!estAdmin_(user)) throw erreur_('Seul un administrateur valide la fin du chantier.');
  const dos = dossierOuErreur_(d.dossierId);
  const ouverts = all_('ResteAFaire').filter(function (x) { return x.dossierId === dos.id && x.fait !== 'oui'; });
  if (ouverts.length) throw erreur_('Il reste ' + ouverts.length + ' élément' + (ouverts.length > 1 ? 's' : '') + ' à faire.');
  majDossier_(dos.id, { rafValide: 'oui', rafValideLe: jour_(new Date()), rafValidePar: user.nom || user.email });
  log_(dos.id, user, 'Reste à faire validé', 'Fin de chantier validée');
}

/**
 * PV de réception fait sur place et signé par le client sur l'écran :
 * d = { id, pvStatut, reserves, clientNom, signatureClient, signatureTech (images PNG en base64) }
 * Le PDF est rangé dans les documents du chantier (type « pv »).
 */
function pvSigne_(d, user) {
  const dos = dossierOuErreur_(d.id);
  if (!estAdmin_(user) && !estChantier_(dos)) throw erreur_('Ce dossier n\'est pas encore un chantier.');
  const statut = String(d.pvStatut || '');
  if (['sans_reserves', 'avec_reserves', 'refusee'].indexOf(statut) < 0) throw erreur_('Indiquez si la réception est prononcée sans réserve, avec réserves ou refusée.');
  const reserves = String(d.reserves || '').trim();
  if (statut === 'avec_reserves' && !reserves) throw erreur_('Écrivez les réserves du client.');
  const motifs = String(d.motifs || '').trim();
  if (statut === 'refusee' && !motifs) throw erreur_('Écrivez les motifs du refus.');
  const delai = String(d.delai || '').trim();
  const clientNom = String(d.clientNom || '').trim();
  if (!clientNom) throw erreur_('Indiquez le nom de la personne qui signe.');
  const png = function (x) { const m = /^data:image\/png;base64,([A-Za-z0-9+\/=]+)$/.exec(String(x || '')); return m ? m[1] : ''; };
  const sigClient = png(d.signatureClient);
  if (!sigClient) throw erreur_('La signature du client est nécessaire.');
  const sigTech = png(d.signatureTech);
  if (sigClient.length > 400000 || sigTech.length > 400000) throw erreur_('Signature trop lourde, recommencez.');
  const aujourdhui = jour_(new Date());
  const html = htmlPV_({
    dos: dos, statut: statut, reserves: reserves, motifs: motifs, delai: delai, clientNom: clientNom,
    travaux: String(d.travaux || '').trim() || dos.chantier || dos.client || '',
    lieuFait: String(d.lieuFait || '').trim(), representant: String(d.representant || '').trim() || user.nom || user.email,
    date: aujourdhui, sigClient: sigClient, sigTech: sigTech
  });
  const nom = 'PV de réception ' + (dos.chantier || dos.client || 'chantier') + ' ' + aujourdhui + '.pdf';
  const pdf = Utilities.newBlob(html, 'text/html', 'pv.html').getAs('application/pdf').setName(nom);
  const fichier = dossierDrive_(dos).createFile(pdf);
  if (docsPartages_().indexOf('pv') >= 0) partagerParLien_(fichier);
  insert_('Documents', {
    id: nouvelId_('P'), dossierId: dos.id, type: 'pv', fichier: fichier.getId(), nom: nom, mime: 'application/pdf',
    date: horodatage_(new Date()), auteur: user.nom || user.email, demo: dos.demo
  });
  log_(dos.id, user, 'PV de réception signé par le client sur place (' + (statut === 'refusee' ? 'réception refusée' : LIB_PV[statut]) + ')', clientNom);
  if (statut !== 'refusee') {
    majDossier_(dos.id, { pvClient: clientNom });
    enregistrerPV_({ id: dos.id, pvStatut: statut, reserves: reserves, sansMail: true }, user);
  }
  // Mail à Stéphane (adresse « contact » des réglages, ou celle choisie dans Réglages > Mails), PV en pièce jointe
  const vars = varsDossier_(trouver_('Dossiers', 'id', dos.id));
  vars.pv = statut === 'refusee' ? 'réception refusée' : LIB_PV[statut];
  vars.reserves = statut === 'avec_reserves' ? 'Réserves :\n' + reserves + (delai ? '\n\nDélai pour les lever : ' + delai : '')
    : statut === 'refusee' ? 'Motifs du refus :\n' + motifs : '';
  vars.signe_par = user.nom || user.email;
  envoyerMaintenant_('pv_signe', vars, dos.id);
}

/** Image du logo de l'entreprise, prête à être glissée dans une page (adresse de données), ou '' */
function logoDataUri_() {
  try {
    const b = UrlFetchApp.fetch(CONFIG.APP_URL + '/logo.png', { muteHttpExceptions: true });
    if (b.getResponseCode() !== 200) return '';
    return 'data:image/png;base64,' + Utilities.base64Encode(b.getContent());
  } catch (e) { Logger.log('Logo : ' + e); return ''; }
}

/** Page du PV de réception, sur le modèle de la fiche PROFEEL (page 1) : cases cochées, signatures, coordonnées de l'entreprise */
function htmlPV_(p) {
  const reg = lireReglages_();
  const val = function (k) { return reg[k] !== undefined && reg[k] !== '' ? reg[k] : REGLAGES_DEFAUT[k]; };
  const e = function (t) { return String(t === undefined || t === null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>'); };
  const dos = p.dos;
  const nomEnt = val('entreprise') || NOM_APPLI;
  const adresse = val('entrepriseAdresse') || reg.departAdresse || '';
  const logo = logoDataUri_();
  const case_ = function (on) {
    return '<span style="display:inline-block;width:11px;height:11px;border:1.5px solid #2b6f9e;background:#fff;text-align:center;font-size:10px;line-height:11px;font-weight:bold;color:#111">' + (on ? 'X' : '&nbsp;') + '</span>&nbsp; ';
  };
  const ligne = function (txt) { return '<span style="border-bottom:1px dotted #777;padding:0 4px">' + (txt ? e(txt) : '&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;') + '</span>'; };
  return '<html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,sans-serif;font-size:11.5px;color:#222;margin:0}' +
    'h1{font-size:26px;font-weight:normal;margin:26px 0 14px;letter-spacing:.5px}' +
    '.coord td{padding:1px 8px 1px 0;font-size:11px}' +
    '.panneau{background:#eaf1f6;padding:22px 26px}.panneau p{margin:7px 0;line-height:1.7}' +
    '.sig{width:47%;display:inline-block;vertical-align:top;margin-right:3%}.sig img,.sig .vide{height:80px;width:100%;background:#fff;border:0}' +
    '.petit{font-size:9.5px;color:#666}' +
    '</style></head><body>' +
    '<table width="100%"><tr><td valign="top"><div class="coord"><b>ENTREPRISE</b><br><b>' + e(nomEnt) + '</b><br>' +
    (adresse ? 'Adresse : ' + e(adresse) + '<br>' : '') +
    'Tél. : ' + e(val('entrepriseTel')) + ' &nbsp;/ Mail : ' + e(val('entrepriseMail')) + '<br>' +
    (val('entrepriseSite') ? 'Site internet : ' + e(val('entrepriseSite')) + '<br>' : '') +
    (val('entrepriseSiret') ? 'SIRET : ' + e(val('entrepriseSiret')) : '') + '</div></td>' +
    '<td align="right" valign="top">' + (logo ? '<img src="' + logo + '" width="170">' : '') + '</td></tr></table>' +
    '<h1>PROCÈS-VERBAL DE RÉCEPTION</h1>' +
    '<div class="panneau">' +
    '<p>Je soussigné, Monsieur/Madame ' + ligne(p.clientNom) + '<br>agissant en qualité de Maître d\'ouvrage (client),<br>' +
    'après avoir procédé à la visite des travaux exécutés par l\'entreprise ' + ligne(nomEnt) + '<br>' +
    '<b>au titre du marché</b> faisant objet du devis n° ' + ligne(dos.numDevis || '') + ' en date du ' + ligne(dos.dateDevis ? formatFr_(dos.dateDevis) : '') + '<br>' +
    '<b>relatif à des travaux</b> de ' + ligne(p.travaux) + '<br>' +
    '<b>à l\'adresse</b> ' + ligne(dos.lieu || '') + '<br>' +
    'en présence du représentant de l\'entreprise : ' + ligne(p.representant) + '</p>' +
    '<p><b>déclare que :</b> <span class="petit">(cocher la mention utile)</span><br>' +
    '&nbsp;&nbsp;&nbsp;' + case_(p.statut === 'sans_reserves') + 'La réception est prononcée sans réserve.<br>' +
    '&nbsp;&nbsp;&nbsp;' + case_(p.statut === 'avec_reserves') + 'La réception est prononcée avec réserves mentionnées dans l\'état ci-dessous.</p>' +
    '<p>L\'entreprise lèvera ces réserves dans un délai de : <span class="petit">(inscrire le délai ainsi négocié)</span> ' + (p.statut === 'avec_reserves' ? ligne(p.delai) : '') + '</p>' +
    (p.statut === 'avec_reserves' ? '<div style="background:#fff;padding:8px 10px;margin:4px 0 8px"><b>Réserves du client :</b><br>' + e(p.reserves) + '</div>' : '') +
    '<p>' + case_(p.statut === 'refusee') + 'La réception est refusée – différée pour les motifs suivants</p>' +
    (p.statut === 'refusee' ? '<div style="background:#fff;padding:8px 10px;margin:4px 0 8px">' + e(p.motifs) + '</div>' : '<div style="height:60px">&nbsp;</div>') +
    '<p>Fait à (lieu) : ' + ligne(p.lieuFait) + ' &nbsp;&nbsp;&nbsp; Le (date) : ' + ligne(formatFr_(p.date)) + '</p>' +
    '<p><b>Signatures</b></p><div>' +
    '<div class="sig">Le maître d\'ouvrage (client)<br>' + e(p.clientNom) + '<br><img src="data:image/png;base64,' + p.sigClient + '"></div>' +
    '<div class="sig">L\'entreprise<br>' + e(p.representant) + '<br>' + (p.sigTech ? '<img src="data:image/png;base64,' + p.sigTech + '">' : '<div class="vide">&nbsp;</div>') + '</div>' +
    '</div></div>' +
    '<p class="petit" style="margin-top:10px">Procès-verbal établi et signé sur place avec l\'appli ' + e(nomEnt) + ', le ' + formatFr_(p.date) + '. Modèle d\'après la fiche de réception PROFEEL.</p>' +
    '</body></html>';
}

/** Renomme un document (dans l'appli et dans Google Drive, en gardant l'extension du fichier) */
function renommerDocument_(d, user) {
  const doc = trouver_('Documents', 'id', d.id);
  if (!doc) throw erreur_('Document introuvable.');
  const nom = String(d.nom || '').trim();
  if (!nom) throw erreur_('Indiquez un nom.');
  update_('Documents', 'id', doc.id, { nom: nom });
  try {
    const f = DriveApp.getFileById(doc.fichier);
    const ext = (String(f.getName()).match(/\.[a-z0-9]{2,5}$/i) || [''])[0];
    f.setName(nom + (ext && !nom.toLowerCase().endsWith(ext.toLowerCase()) ? ext : ''));
  } catch (e) { Logger.log('Renommage Drive : ' + e); }
  log_(doc.dossierId, user, 'Document renommé', (doc.nom || '') + ' → ' + nom);
}

/** Retire un document du PV ; le fichier part dans la corbeille Google Drive (récupérable 30 jours) */
function supprimerDocument_(d, user) {
  const doc = trouver_('Documents', 'id', d.id);
  if (!doc) throw erreur_('Document introuvable.');
  delete_('Documents', 'id', doc.id);
  try { DriveApp.getFileById(doc.fichier).setTrashed(true); } catch (e) { Logger.log('Corbeille : ' + e); }
  log_(doc.dossierId, user, 'Document retiré', doc.nom || '');
}

/* ==================================================================
 * 4 bis. CORRECTIONS : RETOUR EN ARRIÈRE, SUPPRESSIONS, DOSSIER À LA MAIN
 * ================================================================== */

/** Étape précédente d'un dossier (null s'il n'y en a pas) */
function etapePrecedenteDe_(dos) {
  const aDesCommandes = all_('Commandes').some(function (c) { return c.dossierId === dos.id; });
  return {
    devis_envoye: 'devis_a_faire',
    commande: 'devis_envoye',
    materiel: 'commande',
    planifie: aDesCommandes ? 'materiel' : 'commande',
    en_cours: 'planifie',
    termine: 'en_cours',
    facture: 'termine',
    refuse: 'devis_envoye',
    ignore: 'devis_a_faire'
  }[dos.etape] || null;
}

function motifObligatoire_(d) {
  const m = String(d.motif || '').trim();
  if (!m) throw erreur_('Indiquez le motif du changement.');
  return m;
}

/** Revient d'une étape en arrière, en remettant les rappels à zéro à partir d'aujourd'hui */
function etapePrecedente_(d, user) {
  const dos = dossierOuErreur_(d.id);
  const motif = motifObligatoire_(d);
  const cible = etapePrecedenteDe_(dos);
  if (!cible) throw erreur_('Ce dossier est déjà à la première étape.');
  const today = jour_(new Date());
  const patch = { etape: cible };

  if (cible === 'devis_envoye') {
    // La relance client repart d'aujourd'hui
    const delai = Number(dos.delaiRelance || delaiMail_('relance_client'));
    patch.prochaineRelance = jour_(ajouterJours_(today, delai));
    patch.dateValidation = '';
    patch.motifRefus = '';
    patch.commentaireRefus = '';
    patch.dateCloture = '';
    resetRelance_('relance_client|' + dos.id);
  }
  if (cible === 'devis_a_faire') {
    patch.dateCloture = '';
    marquerRelance_('devis_a_faire|' + dos.id, today);
  }
  if (cible === 'commande') marquerRelance_('commande_materiel|' + dos.id, today);
  if ((dos.etape === 'planifie') && (cible === 'commande' || cible === 'materiel')) {
    patch.dateDebut = '';
    patch.dateFin = '';
    supprimerInterventions_(dos.id);
  }
  if (dos.etape === 'en_cours') patch.avancement = '0';
  if (dos.etape === 'termine') {
    patch.dateFinChantier = '';
    // La facture finale pas encore faite n'a plus lieu d'être
    all_('Factures').forEach(function (f) {
      if (f.dossierId === dos.id && f.type === 'finale' && f.faite !== 'oui') delete_('Factures', 'id', f.id);
    });
  }
  if (dos.etape === 'facture') {
    patch.factureFaite = 'non';
    patch.dateCloture = '';
    all_('Factures').forEach(function (f) {
      if (f.dossierId === dos.id && f.type === 'finale') update_('Factures', 'id', f.id, { faite: 'non', dateFaite: '' });
    });
    marquerRelance_('a_facturer|' + dos.id, today);
  }
  majDossier_(dos.id, patch);
  log_(dos.id, user, 'Retour à « ' + ETAPES[cible] + ' »', motif);
}

/** Dossier créé à la main, sans rendez-vous dans l'agenda */
function creerDossier_(d, user) {
  const client = String(d.client || '').trim();
  if (!client) throw erreur_('Le nom du client est obligatoire.');
  const now = new Date();
  const today = jour_(now);
  const id = nouvelId_('D');
  const dos = {
    id: id, eventKey: '', dateRdv: d.dateRdv || today, heureRdv: '', titreRdv: 'Dossier créé à la main',
    lieu: d.lieu || '', descriptionRdv: d.notes || '', client: client, etape: 'devis_a_faire',
    avancement: '0', demo: 'non', creeLe: horodatage_(now), majLe: horodatage_(now)
  };
  if (d.numDevis) {
    const delai = Number(delaiMail_('relance_client'));
    dos.etape = 'devis_envoye';
    dos.numDevis = d.numDevis;
    dos.dateDevis = today;
    dos.prochaineRelance = jour_(ajouterJours_(today, delai));
  }
  insert_('Dossiers', dos);
  log_(id, user, 'Dossier créé à la main', d.numDevis ? 'Devis ' + d.numDevis : '');
  return id;
}

/** Supprime un dossier et tout ce qui lui est rattaché (les fichiers Drive sont gardés) */
function supprimerDossier_(d, user) {
  const dos = dossierOuErreur_(d.id);
  const motif = motifObligatoire_(d);
  effacerDossier_(dos, user, motif, d.fichiers === 'oui');
}

/** Supprime plusieurs dossiers d'un coup (réservé aux administrateurs) */
function supprimerDossiers_(d, user) {
  const motif = motifObligatoire_(d);
  const ids = (d.ids || []).map(String).filter(Boolean);
  if (!ids.length) throw erreur_('Cochez au moins un dossier.');
  if (ids.length > 100) throw erreur_('100 dossiers au maximum à la fois.');
  if (Number(d.nombre) !== ids.length) throw erreur_('Le nombre tapé ne correspond pas au nombre de dossiers cochés (' + ids.length + ').');
  let n = 0;
  ids.forEach(function (id) {
    const dos = trouver_('Dossiers', 'id', id);
    if (!dos) return;
    effacerDossier_(dos, user, motif, d.fichiers === 'oui');
    n++;
  });
  return { supprimes: n };
}

/* ---------- Fusion de dossiers ---------- */

/** Conversations Kraaft reliées à un dossier (plusieurs possibles après une fusion) */
function idsKraaft_(dos) {
  return String(dos.kraaft || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
}

/** Rendez-vous d'agenda des dossiers absorbés par une fusion : { cléAgenda: dossier gardé } (évite qu'ils reviennent) */
function clesFusionnees_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('FUSION_CLES') || '{}'); } catch (e) { return {}; }
}

/** Remplace un numéro de dossier par un autre dans toute une feuille, en une seule écriture */
function rattacherLignes_(name, anciens, nouveau) {
  const sh = sheet_(name);
  const der = sh.getLastRow();
  if (der < 2) return 0;
  const col = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].indexOf('dossierId');
  if (col < 0) return 0;
  const zone = sh.getRange(2, col + 1, der - 1, 1);
  const vals = zone.getDisplayValues();
  let n = 0;
  vals.forEach(function (v) { if (anciens.indexOf(String(v[0])) >= 0) { v[0] = nouveau; n++; } });
  if (n) zone.setValues(vals);
  delete CACHE_[name];
  return n;
}

/**
 * Fusionne des dossiers dans un dossier principal : discussion, documents, commandes, factures, interventions,
 * historique et présences passent dans le dossier principal ; les champs vides du principal sont complétés.
 * Les dossiers absorbés disparaissent ensuite. Réservé aux administrateurs.
 */
function fusionnerDossiers_(d, user) {
  const principal = dossierOuErreur_(d.principal);
  const ids = (d.autres || []).map(String).filter(function (x) { return x && x !== principal.id; });
  if (!ids.length) throw erreur_('Cochez au moins un dossier à fusionner.');
  if (Number(d.nombre) !== ids.length + 1) throw erreur_('Le nombre tapé ne correspond pas au nombre total de dossiers (' + (ids.length + 1) + ').');
  const autres = ids.map(dossierOuErreur_);
  // 1. Champs : on complète ce qui est vide dans le principal
  const patch = {};
  const garder = ['id', 'etape', 'eventKey', 'creeLe', 'majLe', 'demo', 'kraaft', 'descriptionRdv', 'avancement', 'source'];
  SCHEMA.Dossiers.forEach(function (k) {
    if (garder.indexOf(k) >= 0 || String(principal[k] || '') !== '') return;
    const v = autres.map(function (a) { return a[k]; }).filter(function (x) { return String(x || '') !== ''; })[0];
    if (v !== undefined) patch[k] = v;
  });
  const descs = [principal.descriptionRdv].concat(autres.map(function (a) { return a.descriptionRdv; }))
    .filter(function (x, i, t) { return x && t.indexOf(x) === i; });
  if (descs.length > 1) patch.descriptionRdv = descs.join('\n\n');
  const kraaft = idsKraaft_(principal);
  autres.forEach(function (a) { idsKraaft_(a).forEach(function (k) { if (kraaft.indexOf(k) < 0) kraaft.push(k); }); });
  if (kraaft.join(',') !== String(principal.kraaft || '')) patch.kraaft = kraaft.join(',');
  // 2. Tout ce qui est rattaché passe dans le dossier principal
  ['Commandes', 'Factures', 'Commentaires', 'Documents', 'Interventions', 'Historique', 'TravauxSupp', 'ResteAFaire'].forEach(function (name) {
    rattacherLignes_(name, ids, principal.id);
  });
  // Présences : les chantiers cités dans les journées
  lireTable_('Pointages').forEach(function (p) {
    if (!p.lieux || !ids.some(function (id) { return p.lieux.indexOf(id) >= 0; })) return;
    let lieux = p.lieux;
    ids.forEach(function (id) { lieux = lieux.split('"' + id + '"').join('"' + principal.id + '"'); });
    update_('Pointages', 'id', p.id, { lieux: lieux });
  });
  // 3. Les fichiers Drive rejoignent le dossier du principal
  let deplaces = 0;
  try {
    const dossierCible = (principal.dossierDrive || patch.dossierDrive) ? DriveApp.getFolderById(principal.dossierDrive || patch.dossierDrive) : null;
    if (dossierCible) {
      autres.forEach(function (a) {
        if (!a.dossierDrive || a.dossierDrive === dossierCible.getId()) return;
        try {
          const src = DriveApp.getFolderById(a.dossierDrive);
          const it = src.getFiles();
          while (it.hasNext()) { it.next().moveTo(dossierCible); deplaces++; }
          src.setTrashed(true);
        } catch (e) { Logger.log('Fusion Drive : ' + e); }
      });
    }
  } catch (e) { Logger.log('Fusion Drive : ' + e); }
  // 4. Les rendez-vous d'agenda des dossiers absorbés ne doivent pas recréer de dossier
  const cles = clesFusionnees_();
  autres.forEach(function (a) { if (a.eventKey) cles[a.eventKey] = principal.id; });
  PropertiesService.getScriptProperties().setProperty('FUSION_CLES', JSON.stringify(cles));
  // 5. On enregistre et on retire les dossiers absorbés
  majDossier_(principal.id, patch);
  autres.forEach(function (a) { delete_('Dossiers', 'id', a.id); });
  log_(principal.id, user, 'Fusion de dossiers', autres.map(function (a) { return a.client || a.titreRdv; }).join(', ') + ' → ' + (principal.client || principal.titreRdv));
  try { majTemps_(principal.id); } catch (e) { /* calcul des temps : sans gravité */ }
  return { fusionnes: autres.length, fichiersDeplaces: deplaces };
}

/** Efface un dossier et tout ce qui lui est rattaché ; ses fichiers Drive vont à la corbeille si demandé (récupérables 30 jours) */
function effacerDossier_(dos, user, motif, fichiers) {
  supprimerInterventions_(dos.id);
  if (fichiers) {
    all_('Documents').concat(all_('Commentaires')).forEach(function (x) {
      if (x.dossierId === dos.id && x.fichier) { try { DriveApp.getFileById(x.fichier).setTrashed(true); } catch (e) { /* déjà retiré */ } }
    });
    if (dos.dossierDrive) { try { DriveApp.getFolderById(dos.dossierDrive).setTrashed(true); } catch (e) { /* déjà retiré */ } }
  }
  ['Commandes', 'Factures', 'Commentaires', 'Documents'].forEach(function (name) {
    supprimerLignes_(name, function (x) { return x.dossierId === dos.id; });
  });
  delete_('Dossiers', 'id', dos.id);
  log_(dos.id, user, 'Dossier supprimé', (dos.client || dos.titreRdv) + ' – ' + motif + (fichiers ? ' (fichiers mis à la corbeille)' : ''));
}

function supprimerCommande_(d, user) {
  const c = trouver_('Commandes', 'id', d.id);
  if (!c) throw erreur_('Commande introuvable.');
  const motif = motifObligatoire_(d);
  delete_('Commandes', 'id', c.id);
  const dos = trouver_('Dossiers', 'id', c.dossierId);
  const reste = all_('Commandes').some(function (x) { return x.dossierId === c.dossierId; });
  if (dos && dos.etape === 'materiel' && !reste) {
    majDossier_(dos.id, { etape: 'commande' });
    marquerRelance_('commande_materiel|' + dos.id, jour_(new Date()));
  }
  log_(c.dossierId, user, 'Commande matériel supprimée', c.fournisseur + ' – ' + motif);
}

function modifierFacture_(d, user) {
  const f = trouver_('Factures', 'id', d.id);
  if (!f) throw erreur_('Facture introuvable.');
  const patch = {};
  if (d.pourcentage !== undefined && f.type === 'intermediaire') {
    const p = Math.round(Number(d.pourcentage) || 0);
    if (p <= 0 || p >= 100) throw erreur_('Indiquez un pourcentage entre 1 et 99.');
    patch.pourcentage = String(p);
  }
  if (d.commentaire !== undefined) patch.commentaire = String(d.commentaire);
  update_('Factures', 'id', f.id, patch);
  log_(f.dossierId, user, 'Facture modifiée', (patch.pourcentage || f.pourcentage) + ' %');
}

function supprimerFacture_(d, user) {
  const f = trouver_('Factures', 'id', d.id);
  if (!f) throw erreur_('Facture introuvable.');
  if (f.type === 'finale') throw erreur_('La facture finale se retire en revenant à l\'étape « Chantier en cours ».');
  const motif = motifObligatoire_(d);
  delete_('Factures', 'id', f.id);
  log_(f.dossierId, user, 'Demande de facture intermédiaire supprimée', f.pourcentage + ' % – ' + motif);
}

/** Annule une « facture faite » */
function annulerFacture_(d, user) {
  const f = trouver_('Factures', 'id', d.id);
  if (!f) throw erreur_('Facture introuvable.');
  const motif = motifObligatoire_(d);
  update_('Factures', 'id', f.id, { faite: 'non', dateFaite: '' });
  marquerRelance_((f.type === 'finale' ? 'a_facturer|' + f.dossierId : 'facture_inter|' + f.id), jour_(new Date()));
  if (f.type === 'finale') {
    const dos = trouver_('Dossiers', 'id', f.dossierId);
    if (dos && dos.etape === 'facture') majDossier_(dos.id, { etape: 'termine', factureFaite: 'non', dateCloture: '' });
  }
  log_(f.dossierId, user, 'Facture remise « à faire »', motif);
}

/** Un technicien ne modifie ou ne supprime que ses propres messages */
function auteurOuAdmin_(c, user) {
  if (!estAdmin_(user) && c.auteurEmail !== user.email) throw erreur_('Vous ne pouvez modifier que vos propres messages.');
}

function modifierCommentaire_(d, user) {
  const c = trouver_('Commentaires', 'id', d.id);
  if (!c) throw erreur_('Commentaire introuvable.');
  auteurOuAdmin_(c, user);
  update_('Commentaires', 'id', c.id, { texte: String(d.texte || '').trim() });
  log_(c.dossierId, user, 'Commentaire modifié', '');
}

function supprimerCommentaire_(d, user) {
  const c = trouver_('Commentaires', 'id', d.id);
  if (!c) throw erreur_('Commentaire introuvable.');
  auteurOuAdmin_(c, user);
  delete_('Commentaires', 'id', c.id);
  log_(c.dossierId, user, c.photo || c.fichier ? 'Fichier retiré de la discussion' : 'Message supprimé', String(c.texte || '').slice(0, 60));
}

/* ==================================================================
 * 5. AGENDA GOOGLE
 * ================================================================== */

function agenda_() {
  const reg = lireReglages_();
  if (!reg.agendaId) return CalendarApp.getDefaultCalendar();
  return agendaParId_(reg.agendaId);
}

/** Agenda partagé (ex. celui du compte de l'entreprise). Jamais d'agenda de secours :
 *  s'il est inaccessible, on s'arrête au lieu d'écrire dans l'agenda personnel du compte qui fait tourner le programme. */
function agendaParId_(id) {
  id = String(id).trim();
  let cal = CalendarApp.getCalendarById(id);
  if (!cal) {
    // Partagé mais pas encore ajouté à la liste : on l'ajoute, sans l'afficher
    try { cal = CalendarApp.subscribeToCalendar(id, { hidden: false, selected: false }); } catch (e) { cal = null; }
  }
  if (!cal) {
    throw erreur_('Agenda « ' + id + ' » inaccessible. Vérifiez qu\'il est bien partagé avec ' +
      Session.getEffectiveUser().getEmail() + ' avec le droit « Apporter des modifications aux événements ».');
  }
  return cal;
}

/** Garde la dernière erreur d'agenda pour l'afficher sur le tableau de bord de l'admin (vide = tout va bien) */
function noterAgenda_(e) {
  const props = PropertiesService.getScriptProperties();
  if (e) props.setProperty('ERREUR_AGENDA', String(e.message || e).slice(0, 400));
  else props.deleteProperty('ERREUR_AGENDA');
}

/** Ajoute l'adresse de réponse choisie dans les Réglages à un mail */
function avecReponse_(mail) {
  const r = String(lireReglages_().emailReponses || '').trim();
  if (r) mail.replyTo = r;
  return mail;
}

function normaliser_(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Lit l'agenda et crée un dossier pour chaque nouveau rendez-vous « devis ». Renvoie le nombre de dossiers créés. */
/** Mots d'un réglage (« a, b, c ») → liste normalisée */
function motsReglage_(texte) {
  return String(texte || '').split(',').map(normaliser_).map(function (s) { return s.trim(); }).filter(Boolean);
}
/** Le mot est-il présent comme mot entier ? (« sav » ne doit pas trouver « savon ») */
function contientMot_(texte, mot) {
  const m = mot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(^|[^a-z0-9])' + m + '([^a-z0-9]|$)').test(texte);
}
/**
 * Nature d'un rendez-vous d'après ses mots : 'sav', 'facture', 'devis' ou '' (rien à reprendre).
 * Les mots « facture » et « SAV » passent avant ceux des devis.
 */
function natureRdv_(texte, reg) {
  if (motsReglage_(reg.motsSav).some(function (m) { return contientMot_(texte, m); })) return 'sav';
  if (motsReglage_(reg.motsFacture).some(function (m) { return contientMot_(texte, m); })) return 'facture';
  if (motsDevis_(reg).some(function (m) { return texte.indexOf(m) >= 0; })) return 'devis';
  return '';
}
/** Mots des devis, sans ceux des factures et du SAV (au cas où ils ont été ajoutés aux deux) */
function motsDevis_(reg) {
  const autres = motsReglage_(reg.motsSav).concat(motsReglage_(reg.motsFacture));
  return motsReglage_(reg.motsCles || 'devis').filter(function (m) { return autres.indexOf(m) < 0; });
}

/**
 * Rendez-vous « facture » ou « SAV » : le dossier part directement dans « À facturer ».
 * Facture : rappel de facture à faire. SAV : facture à faire, ou « sans facture » (garantie) au choix.
 */
function versAFacturer_(id, nature, titre, dateRdv) {
  majDossier_(id, { nature: nature, etape: 'termine', dateFinChantier: dateRdv || jour_(new Date()) });
  if (all_('Factures').some(function (f) { return f.dossierId === id && f.faite !== 'oui' && f.faite !== 'sans'; })) return;
  insert_('Factures', {
    id: nouvelId_('F'), dossierId: id, type: nature === 'sav' ? 'sav' : 'finale', pourcentage: '',
    commentaire: (nature === 'sav' ? 'SAV' : 'Facture') + ' repéré dans l\'agenda : ' + titre,
    dateDemande: dateRdv || jour_(new Date()), demandePar: 'Agenda', faite: 'non', dateFaite: '', demo: 'non'
  });
}

function scannerAgenda_() {
  const reg = lireReglages_();
  const mots = motsDevis_(reg).concat(motsReglage_(reg.motsFacture), motsReglage_(reg.motsSav));
  const now = new Date();
  const debut = ajouterJours_(jour_(now), -Number(reg.joursAgendaPasse || 60));
  const fin = ajouterJours_(jour_(now), Number(reg.joursAgendaFutur || 60));
  const events = agenda_().getEvents(debut, fin);
  const connus = clesFusionnees_();
  const parCle = {};
  all_('Dossiers').forEach(function (d) { if (d.eventKey) { connus[d.eventKey] = true; parCle[d.eventKey] = d; } });
  let n = 0;
  events.forEach(function (ev) {
    const titre = ev.getTitle() || '';
    if (titre.indexOf('🔨') === 0 || titre.indexOf('🌴') === 0) return;
    try { if (ev.getTag('suiviAffaires')) return; } catch (e) { /* pas de marque */ }
    const key = ev.getId() + '|' + ev.getStartTime().toISOString();
    // Dossier encore dans « Devis à faire » : on reprend le titre et les notes du rendez-vous s'ils ont changé dans l'agenda
    const connu = parCle[key];
    if (connu && connu.etape === 'devis_a_faire' && !connu.numDevis) {
      const desc = String(ev.getDescription() || '').slice(0, 2000);
      if (connu.titreRdv !== titre || connu.descriptionRdv !== desc) {
        update_('Dossiers', 'id', connu.id, { titreRdv: titre, descriptionRdv: desc, lieu: ev.getLocation() || connu.lieu, majLe: horodatage_(now) });
      }
    }
    const texte = normaliser_(titre + ' ' + (ev.getDescription() || ''));
    if (!natureRdv_(texte, reg)) return;
    if (connus[key]) return;
    connus[key] = true;
    creerDossierEvenement_(ev, key, mots, { nom: 'Agenda' });
    n++;
  });
  // Rendez-vous « facture » ou « SAV » déjà arrivés dans « Devis à faire » : on les range dans « À facturer »
  CACHE_ = {};
  all_('Dossiers').forEach(function (d) {
    if (d.etape !== 'devis_a_faire' || d.nature || d.numDevis) return;
    const nat = natureRdv_(normaliser_((d.titreRdv || '') + ' ' + (d.descriptionRdv || '')), reg);
    if (nat === 'facture' || nat === 'sav') {
      versAFacturer_(d.id, nat, d.titreRdv || d.client, d.dateRdv);
      log_(d.id, { nom: 'Agenda' }, nat === 'sav' ? 'SAV : rangé dans « À facturer »' : 'Facture : rangée dans « À facturer »', '');
    }
  });
  return n;
}

/** Crée le dossier d'un rendez-vous de l'agenda (et le localise si un lieu est indiqué) */
function creerDossierEvenement_(ev, key, mots, qui) {
  const now = new Date();
  const titre = ev.getTitle() || '';
  const id = nouvelId_('D');
  insert_('Dossiers', {
    id: id, eventKey: key, dateRdv: jour_(ev.getStartTime()),
    heureRdv: ev.isAllDayEvent() ? '' : Utilities.formatDate(ev.getStartTime(), tz_(), 'HH:mm'),
    titreRdv: titre, lieu: ev.getLocation() || '', descriptionRdv: String(ev.getDescription() || '').slice(0, 2000),
    client: deviner_client_(titre, mots), etape: titre.indexOf('✅') === 0 ? 'devis_envoye' : 'devis_a_faire',
    avancement: '0', demo: 'non', creeLe: horodatage_(now), majLe: horodatage_(now), source: 'agenda'
  });
  log_(id, qui, 'Rendez-vous repéré', titre);
  // Rendez-vous « facture » ou « SAV » : directement dans « À facturer »
  const nat = natureRdv_(normaliser_(titre + ' ' + (ev.getDescription() || '')), lireReglages_());
  if (nat === 'facture' || nat === 'sav') versAFacturer_(id, nat, titre, jour_(ev.getStartTime()));
  if (ev.getLocation()) {
    try { localiserParAdresse_(id, ev.getLocation()); } catch (e) { Logger.log('Localisation : ' + e); }
  }
  return id;
}

function deviner_client_(titre, mots) {
  let t = String(titre).replace('✅', '');
  mots.forEach(function (m) {
    t = t.replace(new RegExp(m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '');
  });
  t = t.replace(/\b(rdv|rendez-vous|pour|chez)\b/ig, '');
  return t.replace(/^[\s\-–—:|,/]+|[\s\-–—:|,/]+$/g, '').replace(/\s{2,}/g, ' ').trim();
}

/** Ajoute la coche verte au début du titre du rendez-vous */
function cocherAgenda_(eventKey) {
  try {
    const parts = String(eventKey).split('|');
    const start = new Date(parts[1]);
    const evs = agenda_().getEvents(new Date(start.getTime() - 60000), new Date(start.getTime() + 24 * 3600000));
    const ev = evs.filter(function (e) { return e.getId() === parts[0]; })[0];
    if (ev && ev.getTitle().indexOf('✅') !== 0) ev.setTitle('✅ ' + ev.getTitle());
  } catch (e) {
    Logger.log('Coche agenda impossible : ' + e);
  }
}

/* ==================================================================
 * 6. GOOGLE DRIVE
 * ================================================================== */

/* ================================================================
 * REPRISE KRAAFT
 * Reprend dans un dossier la discussion d'une conversation Kraaft (vrais auteurs et vraies dates)
 * et ses documents classés. Les fichiers sont téléchargés depuis Kraaft et rangés dans le dossier Drive.
 * Appelée par lots depuis les écrans (Réglages > Reprise Kraaft). Relancer ne crée pas de doublon.
 *
 * d = {
 *   dossierId, kraaftId (conversation Kraaft),
 *   messages:  [{ kid, auteur, date (ISO), texte, fichier: { url, nom, mime } | null }],
 *   documents: [{ kid, dossier (nom du dossier Kraaft), nom, url, mime, date (ISO), auteur }],
 *   terminer: { date } (chantier « Terminé » dans Kraaft : le dossier part dans les archives)
 * }
 * ================================================================ */
/* ================================================================
 * API KRAAFT (https://api.kraaft.co, clé « Bearer » créée dans les réglages de l'espace Kraaft)
 * La clé reste dans les propriétés du programme : elle n'est jamais renvoyée aux écrans.
 * ================================================================ */
function kraaftApi_(chemin, params, cle) {
  cle = cle || PropertiesService.getScriptProperties().getProperty('KRAAFT_CLE');
  if (!cle) throw erreur_('Clé API Kraaft non enregistrée (Réglages > Reprise Kraaft).');
  const qs = Object.keys(params || {}).filter(function (k) { return params[k] !== undefined && params[k] !== ''; })
    .map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
  const r = UrlFetchApp.fetch('https://api.kraaft.co/v1/' + chemin + (qs ? '?' + qs : ''), {
    headers: { Authorization: 'Bearer ' + cle }, muteHttpExceptions: true
  });
  const code = r.getResponseCode();
  let json = null;
  try { json = JSON.parse(r.getContentText() || 'null'); } catch (e) { json = null; }
  if (code >= 400) {
    const msg = (json && (json.error || json.message)) || r.getContentText().slice(0, 200);
    throw erreur_('Kraaft répond ' + code + (code === 401 ? ' (clé refusée)' : code === 403 ? ' (accès refusé)' : '') + ' : ' + msg);
  }
  const h = r.getAllHeaders();
  const hv = function (n) { const k = Object.keys(h).filter(function (x) { return x.toLowerCase() === n; })[0]; return k ? String(h[k]) : ''; };
  return { json: json, suite: hv('x-kraaft-next-cursor'), encore: hv('x-kraaft-has-more') === 'true' };
}

/** Enregistre la clé API Kraaft après l'avoir essayée */
function enregistrerCleKraaft_(d) {
  const cle = String(d.cle || '').trim();
  const props = PropertiesService.getScriptProperties();
  if (!cle) { props.deleteProperty('KRAAFT_CLE'); props.deleteProperty('KRAAFT_WS'); return { ok: true, efface: true }; }
  const ws = kraaftApi_('workspaces', null, cle).json || [];
  if (!ws.length) throw erreur_('La clé est acceptée, mais aucun espace Kraaft n\'est accessible (l\'API est-elle bien activée ?).');
  props.setProperty('KRAAFT_CLE', cle);
  props.setProperty('KRAAFT_WS', ws[0].workspaceId);
  return { ok: true, espace: ws[0].workspaceName };
}

/** Premier tour d'horizon de l'espace Kraaft : sert à préparer la reprise complète */
function explorerKraaft_() {
  const ws = PropertiesService.getScriptProperties().getProperty('KRAAFT_WS');
  if (!ws) throw erreur_('Enregistrez d\'abord la clé API Kraaft.');
  const out = { espace: ws };
  out.schemas = (kraaftApi_('workspaces/' + ws + '/schemas').json || []).map(function (x) { return x.schemaName + ' [' + x.schemaId + ']'; });
  const sch = kraaftApi_('workspaces/' + ws + '/schemas/room').json || {};
  out.champsConversation = Object.keys(sch.fields || {}).map(function (k) {
    const f = sch.fields[k];
    return k + ' : ' + f.name + ' (' + f.type + (f.options ? ' — ' + f.options.map(function (o) { return o.label; }).join(' / ') : '') + ')';
  });
  // Toutes les conversations (pages de 500)
  const rooms = [];
  let suite = '';
  for (let i = 0; i < 20; i++) {
    const r = kraaftApi_('workspaces/' + ws + '/schemas/room/records', { limit: 500, after: suite });
    (r.json || []).forEach(function (x) { rooms.push(x); });
    if (!r.encore || !r.suite) break;
    suite = r.suite;
  }
  out.nbConversations = rooms.length;
  const libelle = function (k, v) {
    const f = (sch.fields || {})[k];
    if (f && f.options) return (f.options.filter(function (o) { return o.id === v; })[0] || {}).label || v;
    return typeof v === 'object' ? JSON.stringify(v) : v;
  };
  out.exemples = rooms.slice(0, 3).map(function (x) {
    const p = {};
    Object.keys(x.properties || {}).forEach(function (k) { p[k] = libelle(k, x.properties[k].value); });
    return { recordId: x.recordId, roomId: x.roomId, creee: x.createdAt, proprietes: p };
  });
  if (rooms.length) {
    const m = kraaftApi_('workspaces/' + ws + '/rooms/' + rooms[0].roomId + '/messages', { limit: 8 }).json || [];
    out.messagesExemple = m.map(function (x) {
      const c = x.content || {};
      return { id: x.messageId, auteur: x.senderId, date: x.createdAt, type: c.type, texte: c.text ? String(c.text).slice(0, 60) : '', fichier: c.file ? c.file.filename : '' };
    });
    const room = kraaftApi_('workspaces/' + ws + '/rooms/' + rooms[0].roomId).json || {};
    out.conversationExemple = { nom: room.name, archivee: room.archived, privee: room.private, membres: (room.members || []).length, creee: room.createdAt };
  }
  return out;
}

/* ---------- Reprise et synchronisation par l'API ---------- */

const KRAAFT_ETAPES = { 'Non-Assigné': 'devis_a_faire', 'En cours': 'en_cours', 'Terminé': 'facture' };

function kraaftEspace_() {
  const ws = PropertiesService.getScriptProperties().getProperty('KRAAFT_WS');
  if (!ws) throw erreur_('Enregistrez d\'abord la clé API Kraaft.');
  return ws;
}

/** Noms des personnes Kraaft : { identifiant: nom } (l'API ne donne que les identifiants) */
function auteursKraaft_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('KRAAFT_AUTEURS') || '{}'); } catch (e) { return {}; }
}
function ecrireAuteursKraaft_(a) {
  PropertiesService.getScriptProperties().setProperty('KRAAFT_AUTEURS', JSON.stringify(a));
}
/** Nom provisoire d'une personne pas encore nommée */
function nomProvisoireKraaft_(id) {
  return 'Membre Kraaft ' + String(id || '?').slice(-4);
}

/** Schéma des conversations Kraaft (pour traduire les statuts) */
function schemaConversationKraaft_(ws) {
  const sch = kraaftApi_('workspaces/' + ws + '/schemas/room').json || {};
  return sch.fields || {};
}

/** Liste des conversations Kraaft, avec le dossier de l'appli qui leur correspond déjà */
function conversationsKraaft_() {
  const ws = kraaftEspace_();
  const champs = schemaConversationKraaft_(ws);
  const lib = function (k, v) {
    const f = champs[k];
    if (f && f.options) return (f.options.filter(function (o) { return o.id === v; })[0] || {}).label || '';
    return v;
  };
  const lies = {};
  all_('Dossiers').forEach(function (d) { idsKraaft_(d).forEach(function (k) { lies[k] = d.id; }); });
  const out = [];
  let suite = '';
  for (let i = 0; i < 20; i++) {
    const r = kraaftApi_('workspaces/' + ws + '/schemas/room/records', { limit: 500, after: suite });
    (r.json || []).forEach(function (x) {
      const p = x.properties || {};
      const v = function (k) { return p[k] ? p[k].value : ''; };
      const g = v('geolocation') || {};
      out.push({
        roomId: x.roomId, titre: v('title') || '(sans titre)', statut: lib('status', v('status')) || 'Non-Assigné',
        description: v('description') || '', lat: g.lat || '', lng: g.lng || '', responsable: v('responsible') || '',
        creee: x.createdAt || '', dossierId: lies[x.roomId] || ''
      });
    });
    if (!r.encore || !r.suite) break;
    suite = r.suite;
  }
  out.sort(function (a, b) { return String(b.creee).localeCompare(String(a.creee)); });
  const props = PropertiesService.getScriptProperties();
  return {
    conversations: out,
    auteurs: auteursKraaft_(),
    inconnus: JSON.parse(props.getProperty('KRAAFT_INCONNUS') || '{}'),
    sync: props.getProperty('KRAAFT_SYNC') === 'oui',
    regle: regleSyncKraaft_()
  };
}

/** Transforme un message de l'API en message pour importKraaft_ ; apprend les noms au passage */
function messageKraaft_(roomId, id, senderId, date, c, auteurs, inconnus) {
  c = c || {};
  let texte = c.text ? String(c.text) : '';
  if (c.type === 'geolocation' && c.geolocation) {
    const g = c.geolocation;
    texte = '📍 ' + ((g.address && (g.address.description || g.address.formatted)) || (typeof g.address === 'string' ? g.address : '') || 'Position') +
      (g.latitude ? '\nhttps://maps.google.com/?q=' + g.latitude + ',' + g.longitude : '') + (texte ? '\n' + texte : '');
  }
  let fichier = null;
  if (c.file && c.file.url) {
    const d = new Date(date);
    const ext = (String(c.file.filename || '').match(/\.[a-z0-9]{2,5}$/i) || [''])[0];
    const estImage = c.type === 'image' || /\.(jpe?g|png|heic|webp|gif)$/i.test(ext);
    fichier = {
      url: c.file.url,
      nom: estImage ? 'Photo ' + Utilities.formatDate(d, tz_(), "yyyy-MM-dd HH'h'mm") + (ext || '.jpg') : (c.file.filename || 'fichier'),
      mime: ''
    };
  }
  let auteur = auteurs[senderId];
  if (!auteur) {
    auteur = nomProvisoireKraaft_(senderId);
    if (senderId && !inconnus[senderId]) inconnus[senderId] = { exemple: String(texte || (fichier ? fichier.nom : '')).slice(0, 80), roomId: roomId };
  }
  return { kid: 'kraaft:' + id, auteur: auteur, date: date, texte: texte, fichier: fichier };
}

/**
 * Reprend une conversation Kraaft dans l'appli (crée le dossier s'il n'existe pas).
 * Appelée plusieurs fois de suite si la conversation est longue (stop >= 0) ; jamais de doublon.
 */
function reprendreKraaft_(d, user) {
  const ws = kraaftEspace_();
  const roomId = String(d.roomId || '');
  if (!roomId) throw erreur_('Conversation Kraaft manquante.');
  const statut = String(d.statut || '');
  let dos = all_('Dossiers').filter(function (x) { return idsKraaft_(x).indexOf(roomId) >= 0; })[0];
  // Création du dossier
  if (!dos) {
    const room = kraaftApi_('workspaces/' + ws + '/rooms/' + roomId).json || {};
    const now = new Date();
    const cree = d.creee ? new Date(d.creee) : now;
    const etape = KRAAFT_ETAPES[statut] || 'devis_a_faire';
    const id = nouvelId_('D');
    dos = {
      id: id, eventKey: '', dateRdv: jour_(cree), heureRdv: '', titreRdv: 'Repris de Kraaft',
      lieu: '', descriptionRdv: [d.description, 'Repris de Kraaft (statut : ' + (statut || 'Non-Assigné') + ').'].filter(Boolean).join(' '),
      client: String(d.titre || room.name || 'Chantier Kraaft').trim(), etape: etape, avancement: etape === 'facture' ? '100' : '0',
      demo: 'non', creeLe: horodatage_(now), majLe: horodatage_(now), source: 'kraaft', kraaft: roomId
    };
    if (etape !== 'devis_a_faire') { dos.numDevis = 'KRAAFT'; dos.dateDevis = jour_(cree); dos.dateValidation = jour_(cree); }
    if (etape === 'en_cours') dos.dateDebut = jour_(cree);
    insert_('Dossiers', dos);
    if (d.lat && d.lng) {
      const lieu = adresseDePosition_(Number(d.lat), Number(d.lng));
      poserPosition_(id, Number(d.lat), Number(d.lng), lieu || undefined);
    }
    log_(id, user, 'Dossier repris de Kraaft', dos.client);
    dos = trouver_('Dossiers', 'id', id);
  }
  // Messages (du plus récent au plus ancien dans l'API : on remet dans l'ordre)
  const brut = [];
  let suite = '';
  for (let i = 0; i < 40; i++) {
    const r = kraaftApi_('workspaces/' + ws + '/rooms/' + roomId + '/messages', { limit: 500, after: suite });
    (r.json || []).forEach(function (m) { brut.push(m); });
    if (!r.encore || !r.suite) break;
    suite = r.suite;
  }
  brut.reverse();
  const auteurs = auteursKraaft_();
  const props = PropertiesService.getScriptProperties();
  const inconnus = JSON.parse(props.getProperty('KRAAFT_INCONNUS') || '{}');
  // Les messages déjà repris (par fichier) apprennent les noms
  const parKid = {};
  all_('Commentaires').forEach(function (c) { if (c.kraaft && c.dossierId === dos.id) parKid[c.kraaft] = c.auteur; });
  let appris = false;
  brut.forEach(function (m) {
    const nom = parKid['kraaft:' + m.messageId];
    if (nom && m.senderId && !auteurs[m.senderId] && !/^Membre Kraaft /.test(nom)) {
      auteurs[m.senderId] = String(nom).replace(/ \(Kraaft\)$/, '');
      delete inconnus[m.senderId];
      appris = true;
    }
  });
  if (appris) ecrireAuteursKraaft_(auteurs);
  const messages = brut.map(function (m) { return messageKraaft_(roomId, m.messageId, m.senderId, m.createdAt, m.content, auteurs, inconnus); });
  props.setProperty('KRAAFT_INCONNUS', JSON.stringify(inconnus));
  const res = importKraaft_({ dossierId: dos.id, kraaftId: roomId, messages: messages }, user);
  // Chantier terminé : date de fin = dernier message
  if (res.stop < 0 && !res.erreurs.length && (KRAAFT_ETAPES[statut] === 'facture') && !dos.dateCloture) {
    const fin = brut.length ? jour_(new Date(brut[brut.length - 1].createdAt)) : jour_(new Date());
    majDossier_(dos.id, { etape: 'facture', avancement: '100', dateFinChantier: fin, dateCloture: fin });
  }
  res.dossierId = dos.id;
  res.total = messages.length;
  return res;
}

/** Donne un nom aux personnes Kraaft et corrige les messages déjà repris */
function nommerAuteursKraaft_(d) {
  const auteurs = auteursKraaft_();
  const props = PropertiesService.getScriptProperties();
  const inconnus = JSON.parse(props.getProperty('KRAAFT_INCONNUS') || '{}');
  const noms = d.noms || {};
  let corriges = 0;
  Object.keys(noms).forEach(function (id) {
    const nom = String(noms[id] || '').trim();
    if (!nom) return;
    const ancien = auteurs[id] || nomProvisoireKraaft_(id);
    auteurs[id] = nom;
    delete inconnus[id];
    lireTable_('Commentaires').forEach(function (c) {
      if (c.kraaft && c.auteur === ancien + ' (Kraaft)') { update_('Commentaires', 'id', c.id, { auteur: nom + ' (Kraaft)' }); corriges++; }
    });
  });
  ecrireAuteursKraaft_(auteurs);
  props.setProperty('KRAAFT_INCONNUS', JSON.stringify(inconnus));
  return { corriges: corriges };
}

/** Active ou coupe la synchronisation horaire (nouveaux messages Kraaft → appli) */
/** Quand synchroniser : jours (1 = lundi … 7 = dimanche), de telle heure à telle heure, toutes les N heures */
function regleSyncKraaft_() {
  const def = { jours: '1,2,3,4,5', debut: 7, fin: 19, pas: 1 };
  try { return Object.assign(def, JSON.parse(PropertiesService.getScriptProperties().getProperty('KRAAFT_SYNC_REGLE') || '{}')); } catch (e) { return def; }
}

/** Vrai si la synchronisation doit tourner à ce moment (au plus une fois par heure) */
function heureSyncKraaft_(maintenant) {
  const r = regleSyncKraaft_();
  const jour = Number(Utilities.formatDate(maintenant, tz_(), 'u'));
  const h = Number(Utilities.formatDate(maintenant, tz_(), 'H'));
  const jours = String(r.jours).split(',').map(Number);
  if (jours.indexOf(jour) < 0) return false;
  const debut = Number(r.debut), fin = Number(r.fin), pas = Math.max(1, Number(r.pas) || 1);
  if (h < debut || h > fin) return false;
  return (h - debut) % pas === 0;
}

function reglerSyncKraaft_(d) {
  const props = PropertiesService.getScriptProperties();
  if (d.regle) {
    const r = d.regle;
    const jours = String(r.jours || '').split(',').map(Number).filter(function (j) { return j >= 1 && j <= 7; });
    const debut = Math.min(23, Math.max(0, Number(r.debut) || 0));
    const fin = Math.min(23, Math.max(debut, Number(r.fin) || debut));
    const pas = [1, 2, 3, 4, 6, 12, 24].indexOf(Number(r.pas)) >= 0 ? Number(r.pas) : 1;
    if (!jours.length) throw erreur_('Choisissez au moins un jour.');
    props.setProperty('KRAAFT_SYNC_REGLE', JSON.stringify({ jours: jours.join(','), debut: debut, fin: pas === 24 ? debut : fin, pas: pas }));
  }
  if (d.actif === 'oui') {
    kraaftEspace_();
    props.setProperty('KRAAFT_SYNC', 'oui');
    if (!props.getProperty('KRAAFT_CURSEUR')) props.setProperty('KRAAFT_CURSEUR', new Date().toISOString());
  } else {
    props.deleteProperty('KRAAFT_SYNC');
  }
  return { sync: props.getProperty('KRAAFT_SYNC') === 'oui', regle: regleSyncKraaft_() };
}

/** Lancé chaque heure : reprend les nouveaux messages des conversations Kraaft déjà reliées à un dossier */
function syncKraaft_(forcer) {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('KRAAFT_SYNC') !== 'oui' || !props.getProperty('KRAAFT_CLE')) return;
  const maintenant = new Date();
  if (!forcer) {
    if (!heureSyncKraaft_(maintenant)) return;
    const cle = Utilities.formatDate(maintenant, tz_(), 'yyyy-MM-dd HH');
    if (props.getProperty('KRAAFT_DERNIERE') === cle) return;
    props.setProperty('KRAAFT_DERNIERE', cle);
  }
  const ws = props.getProperty('KRAAFT_WS');
  const parRoom = {};
  all_('Dossiers').forEach(function (x) { idsKraaft_(x).forEach(function (k) { parRoom[k] = x.id; }); });
  const auteurs = auteursKraaft_();
  const inconnus = JSON.parse(props.getProperty('KRAAFT_INCONNUS') || '{}');
  let curseur = props.getProperty('KRAAFT_CURSEUR') || new Date().toISOString();
  const aReprendre = {};
  for (let i = 0; i < 10; i++) {
    const r = kraaftApi_('workspaces/' + ws + '/rooms/messages/events', { limit: 500, after: curseur });
    (r.json || []).forEach(function (ev) {
      if (ev.event !== 'sent' || !parRoom[ev.roomId] || !ev.message || !ev.message.after) return;
      (aReprendre[ev.roomId] = aReprendre[ev.roomId] || []).push(
        messageKraaft_(ev.roomId, ev.messageId, ev.senderId, ev.occurredAt, ev.message.after, auteurs, inconnus));
      curseur = ev.flake || curseur;
    });
    if (r.suite) curseur = r.suite;
    if (!r.encore) break;
  }
  props.setProperty('KRAAFT_CURSEUR', curseur);
  props.setProperty('KRAAFT_INCONNUS', JSON.stringify(inconnus));
  const robot = { email: '', nom: 'Synchronisation Kraaft', role: 'admin' };
  Object.keys(aReprendre).forEach(function (roomId) {
    const res = importKraaft_({ dossierId: parRoom[roomId], messages: aReprendre[roomId] }, robot);
    if (res.ajoutes) majDossier_(parRoom[roomId], {});
  });
}

function importKraaft_(d, user) {
  const dos = dossierOuErreur_(d.dossierId);
  const debut = Date.now();
  const out = { ajoutes: 0, deja: 0, erreurs: [], stop: -1 };
  if (d.kraaftId && !dos.kraaft) update_('Dossiers', 'id', dos.id, { kraaft: d.kraaftId });

  const dejaCom = {};
  all_('Commentaires').forEach(function (c) { if (c.kraaft) dejaCom[c.kraaft] = true; });
  const dejaDoc = {};
  all_('Documents').forEach(function (x) { if (x.kraaft) dejaDoc[x.kraaft] = true; });
  const folder = (d.messages || []).some(function (m) { return m.fichier; }) || (d.documents || []).length ? dossierDrive_(dos) : null;

  const messages = d.messages || [];
  for (let i = 0; i < messages.length; i++) {
    if (Date.now() - debut > 240000) { out.stop = i; return out; }
    const m = messages[i];
    if (!m.kid) continue;
    if (dejaCom[m.kid]) { out.deja++; continue; }
    const date = horodatageSec_(m.date ? new Date(m.date) : new Date());
    const ligne = {
      id: nouvelId_('M'), dossierId: dos.id, date: date, auteur: (m.auteur || 'Inconnu') + ' (Kraaft)',
      auteurEmail: '', texte: String(m.texte || '').trim(), photo: '', fichier: '', nomFichier: '', mime: '',
      demo: dos.demo, kraaft: m.kid
    };
    if (m.fichier && m.fichier.url) {
      const f = telechargerKraaft_(m.fichier, folder);
      if (f.erreur) { out.erreurs.push((m.fichier.nom || 'fichier') + ' : ' + f.erreur); continue; }
      partagerParLien_(f.file);
      const mime = f.file.getMimeType();
      if (/^image\//.test(mime)) ligne.photo = f.file.getId();
      else { ligne.fichier = f.file.getId(); ligne.nomFichier = f.file.getName(); }
      ligne.mime = mime;
    }
    if (!ligne.texte && !ligne.photo && !ligne.fichier) continue;
    insert_('Commentaires', ligne);
    dejaCom[m.kid] = true;
    out.ajoutes++;
  }

  const documents = d.documents || [];
  for (let j = 0; j < documents.length; j++) {
    if (Date.now() - debut > 240000) { out.stop = messages.length + j; return out; }
    const x = documents[j];
    if (!x.kid || !x.url) continue;
    if (dejaDoc[x.kid]) { out.deja++; continue; }
    const type = typeDocKraaft_(x.dossier);
    const f = telechargerKraaft_(x, folder);
    if (f.erreur) { out.erreurs.push((x.nom || 'document') + ' : ' + f.erreur); continue; }
    if (docsPartages_().indexOf(type) >= 0) partagerParLien_(f.file);
    insert_('Documents', {
      id: nouvelId_('P'), dossierId: dos.id, type: type, fichier: f.file.getId(), nom: x.nom || f.file.getName(),
      mime: f.file.getMimeType(), date: horodatage_(x.date ? new Date(x.date) : new Date()),
      auteur: (x.auteur || 'Inconnu') + ' (Kraaft)', demo: dos.demo, kraaft: x.kid
    });
    dejaDoc[x.kid] = true;
    out.ajoutes++;
  }

  if (d.terminer) {
    const jourFin = jour_(d.terminer.date ? new Date(d.terminer.date) : new Date());
    majDossier_(dos.id, { etape: 'facture', avancement: '100', dateFinChantier: jourFin, dateCloture: jourFin });
    log_(dos.id, user, 'Reprise Kraaft : chantier terminé, classé dans les archives', '');
  }
  if (out.ajoutes) log_(dos.id, user, 'Reprise Kraaft', out.ajoutes + ' élément(s) repris');
  return out;
}

/** Télécharge un fichier Kraaft (lien signé) dans le dossier Drive. Renvoie { file } ou { erreur }. */
function telechargerKraaft_(f, folder) {
  try {
    const res = UrlFetchApp.fetch(f.url, { muteHttpExceptions: true, followRedirects: true });
    if (res.getResponseCode() !== 200) return { erreur: 'Kraaft a répondu ' + res.getResponseCode() };
    const blob = res.getBlob();
    const mime = f.mime || blob.getContentType() || 'application/octet-stream';
    blob.setContentType(mime);
    blob.setName(f.nom || blob.getName() || 'fichier');
    return { file: folder.createFile(blob) };
  } catch (e) {
    return { erreur: String(e && e.message ? e.message : e) };
  }
}

/**
 * Trouve le dossier de documents de l'appli qui correspond à un dossier Kraaft (Plans → Plans…).
 * S'il n'existe pas (DICT, Arrêtés…), il est créé et ouvert aux techniciens, comme dans Kraaft
 * où tous les membres d'une conversation voient tous ses documents.
 */
function typeDocKraaft_(nomDossier) {
  const nom = String(nomDossier || 'Divers').trim();
  const n = normaliser_(nom).trim();
  const singulier = n.replace(/s$/, '');
  const types = typesDocs_();
  const t = types.filter(function (x) {
    const lib = normaliser_(x.lib).trim();
    return x.cle === n || x.cle === singulier || lib === n || lib.replace(/s$/, '') === singulier;
  })[0];
  if (t) return t.cle;
  let cle = singulier.replace(/[^a-z0-9_]/g, '') || 'divers';
  if (types.some(function (x) { return x.cle === cle; })) return cle;
  // Nouveau dossier de documents
  const liste = types.map(function (x) { return x.cle + ':' + x.lib; }).concat([cle + ':' + nom]).join(',');
  if (lireReglages_().typesDocs === undefined) insert_('Reglages', { cle: 'typesDocs', valeur: liste });
  else update_('Reglages', 'cle', 'typesDocs', { valeur: liste });
  const tech = docsTech_();
  if (tech.indexOf(cle) < 0) {
    tech.push(cle);
    if (lireReglages_().docsTech === undefined) insert_('Reglages', { cle: 'docsTech', valeur: tech.join(',') });
    else update_('Reglages', 'cle', 'docsTech', { valeur: tech.join(',') });
  }
  all_('Utilisateurs').forEach(function (u) {
    const v = String(u.docs || '').trim();
    if (u.role === 'admin' || !v || v === 'aucun') return;
    const l = v.split(',').map(function (x) { return x.trim(); });
    if (l.indexOf(cle) < 0) update_('Utilisateurs', 'email', u.email, { docs: l.concat([cle]).join(',') });
  });
  CACHE_ = {};
  appliquerPartageDocs_();
  return cle;
}

function dossierDrive_(dos) {
  if (dos.dossierDrive) {
    try { return DriveApp.getFolderById(dos.dossierDrive); } catch (e) { /* recréé plus bas */ }
  }
  const root = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER_ID'));
  const nom = (dos.chantier || dos.client || 'Dossier') + ' – ' + (dos.numDevis || dos.id);
  const f = root.createFolder(nom);
  update_('Dossiers', 'id', dos.id, { dossierDrive: f.getId() });
  return f;
}

/**
 * Donne accès au dossier Drive complet aux administrateurs actifs.
 * Les techniciens n'y ont pas accès : ils ouvrent seulement, par lien, les documents de leurs types autorisés.
 */
function partagerDrive_() {
  const id = PropertiesService.getScriptProperties().getProperty('FOLDER_ID');
  if (!id) return;
  const folder = DriveApp.getFolderById(id);
  const owner = Session.getEffectiveUser().getEmail().toLowerCase();
  const deja = folder.getEditors().map(function (u) { return u.getEmail().toLowerCase(); });
  all_('Utilisateurs').forEach(function (u) {
    if (u.actif !== 'non' && u.role === 'admin' && u.email !== owner && deja.indexOf(u.email) < 0) {
      try { folder.addEditor(u.email); } catch (e) { Logger.log('Partage Drive ' + u.email + ' : ' + e); }
    }
  });
}

/* ==================================================================
 * 7. RÉGLAGES
 * ================================================================== */

function lireReglages_() {
  const out = {};
  all_('Reglages').forEach(function (r) { out[r.cle] = r.valeur; });
  return out;
}

function enregistrerReglages_(d) {
  const existants = lireReglages_();
  if (d.zones !== undefined) {
    const zs = zonesTrajet_(d.zones);
    const noms = {};
    if (!zs.length || zs.some(function (z, i) { const doublon = noms[z.nom]; noms[z.nom] = true; return !(z.max > 0) || (i && z.max <= zs[i - 1].max) || doublon || z.nom === 'GD'; })) {
      throw erreur_('Zones mal écrites. Format : nom:km maximum, séparés par des virgules, avec des kilomètres croissants (ex : 1A:5,1B:10,2:20,3:30,4:40,5:50).');
    }
  }
  // Agenda partagé : on vérifie tout de suite qu'il est accessible
  if (d.agendaId !== undefined) {
    d.agendaId = String(d.agendaId).trim();
    if (d.agendaId) agendaParId_(d.agendaId);
    noterAgenda_(null);
  }
  if (d.emailReponses) {
    d.emailReponses = String(d.emailReponses).trim();
    if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(d.emailReponses)) throw erreur_('Adresse de réponse mal écrite.');
  }
  // Clé SMS : un champ laissé vide garde la clé déjà enregistrée
  if (d.smsCle === '' && existants.smsCle) delete d.smsCle;
  Object.keys(REGLAGES_DEFAUT).forEach(function (k) {
    if (d[k] === undefined) return;
    if (existants[k] === undefined) insert_('Reglages', { cle: k, valeur: String(d[k]) });
    else update_('Reglages', 'cle', k, { valeur: String(d[k]) });
  });
  CACHE_ = {};
  const departChange = d.departAdresse !== undefined && d.departAdresse !== existants.departAdresse;
  if (departChange) majDepart_(d.departAdresse);
  if (departChange || (d.zones !== undefined && d.zones !== existants.zones)) recalculerDistances_();
  if (d.docsTech !== undefined && d.docsTech !== existants.docsTech) appliquerPartageDocs_();
}

function enregistrerMails_(mails) {
  (mails || []).forEach(function (m) {
    const patch = {};
    ['active', 'destinataires', 'delaiJours', 'rythmeJours', 'jours', 'heure', 'objet', 'texte', 'copieTechniciens', 'sms', 'push'].forEach(function (k) {
      if (m[k] !== undefined) patch[k] = String(m[k]);
    });
    if (patch.push !== undefined && ['oui', 'non', 'seule'].indexOf(patch.push) < 0) patch.push = 'oui';
    update_('Mails', 'cle', m.cle, patch);
  });
}

function enregistrerUtilisateurs_(users) {
  const valides = (users || []).filter(function (u) { return u.email && /@/.test(u.email); });
  if (!valides.some(function (u) { return u.role === 'admin' && u.actif !== 'non'; })) {
    throw erreur_('Il faut garder au moins un administrateur actif.');
  }
  const accesAvant = {}, avant = {};
  all_('Utilisateurs').forEach(function (u) { accesAvant[u.email] = u.docs || ''; avant[u.email] = u; });
  const sh = sheet_('Utilisateurs');
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, SCHEMA.Utilisateurs.length).clearContent();
  const rows = valides.map(function (u) {
    return [String(u.email).toLowerCase().trim(), u.nom || '', u.role === 'admin' ? 'admin' : 'technicien', u.actif === 'non' ? 'non' : 'oui',
      String(u.telephone || '').trim(), u.sms === 'oui' ? 'oui' : 'non', accesAvant[String(u.email).toLowerCase().trim()] || '',
      (avant[String(u.email).toLowerCase().trim()] || {}).limiter || '', (avant[String(u.email).toLowerCase().trim()] || {}).horaires || '', (avant[String(u.email).toLowerCase().trim()] || {}).derogation || '',
      u.role === 'admin' && u.chantiers === 'oui' ? 'oui' : ''];
  });
  if (rows.length) sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  CACHE_ = {};
  partagerDrive_();
  appliquerPartageDocs_();
}

/* ==================================================================
 * 8. MAILS DE RAPPEL
 * ================================================================== */

function configMail_(cle) {
  return all_('Mails').filter(function (m) { return m.cle === cle; })[0];
}

function delaiMail_(cle) {
  const m = configMail_(cle);
  return m ? Number(m.delaiJours || 0) : 0;
}

function varsDossier_(dos, commande) {
  const reg = lireReglages_();
  return {
    entreprise: reg.entreprise || '',
    client: dos.client || dos.titreRdv || '',
    numero_devis: dos.numDevis || '',
    date_rdv: formatFr_(dos.dateRdv),
    numero_commande: dos.numCommande || '(à saisir)',
    date_validation: formatFr_(dos.dateValidation),
    chantier: dos.chantier || dos.client || '',
    avancement: dos.avancement || '0',
    pv: LIB_PV[dos.pvStatut || ''] || '',
    reserves: dos.pvReserves || '',
    _techniciens: dos.techniciens || '',
    prochaine_relance: formatFr_(dos.prochaineRelance),
    lieu: dos.lieu || '',
    zone: dos.zone ? libelleZone_(dos.zone) : '',
    fournisseur: commande ? commande.fournisseur : '',
    date_livraison: commande ? formatFr_(commande.dateLivraison) : '',
    reception: commande ? LIB_RECEPTION[commande.receptionStatut || ''] || '' : '',
    receptionne_par: commande ? (commande.receptionPar || '') : '',
    numero_bl: commande ? (commande.numBL || '') : '',
    pourcentage: '',
    commentaire: '',
    lien: CONFIG.APP_URL + '/?depuis=mail#/dossier/' + dos.id,
    _id: dos.id
  };
}

function remplir_(modele, vars) {
  return String(modele || '').replace(/\{(\w+)\}/g, function (all, k) {
    return vars[k] !== undefined ? vars[k] : all;
  });
}

function destinataires_(m, vars) {
  const reg = lireReglages_();
  if (reg.modeTest === 'oui') return reg.emailTest || Session.getEffectiveUser().getEmail();
  let parDefaut = reg.emailContact;
  // SAV : sans adresse précisée, tous les administrateurs actifs sont prévenus
  if (m.cle && String(m.cle).indexOf('sav_') === 0) {
    const admins = all_('Utilisateurs').filter(function (u) { return u.role === 'admin' && u.actif !== 'non'; }).map(function (u) { return u.email; });
    if (admins.length) parDefaut = admins.join(',');
  }
  const liste = String(m.destinataires || parDefaut || Session.getEffectiveUser().getEmail()).split(',');
  if (m.copieTechniciens === 'oui' && vars && vars._techniciens) {
    String(vars._techniciens).split(',').forEach(function (t) { liste.push(t); });
  }
  const vus = {};
  return liste.map(function (x) { return x.trim().toLowerCase(); })
    .filter(function (x) { if (!x || vus[x]) return false; vus[x] = true; return true; }).join(',');
}

/** Pièces jointes du PV pour les mails « À facturer » et « PV avec réserves » (15 Mo au total au maximum) */
function piecesPV_(dossierId) {
  const out = { blobs: [], liens: [] };
  let total = 0;
  documentsPV_(dossierId).forEach(function (doc) {
    const lien = 'https://drive.google.com/file/d/' + doc.fichier + '/view';
    out.liens.push({ nom: (doc.type === 'pv' ? 'PV' : 'Réserve') + ' – ' + (doc.nom || 'document'), lien: lien });
    try {
      const blob = DriveApp.getFileById(doc.fichier).getBlob();
      const taille = blob.getBytes().length;
      if (total + taille <= 15 * 1024 * 1024) { out.blobs.push(blob); total += taille; }
    } catch (e) { Logger.log('Pièce jointe : ' + e); }
  });
  return out;
}

function echapper_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function gabaritHtml_(corpsHtml, lien, libelleBouton) {
  return '<div style="font-family:Arial,Helvetica,sans-serif;background:#F3F4F9;padding:24px">' +
    '<div style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:8px;overflow:hidden;border:1px solid #E1E3EE">' +
    '<div style="background:#222468;padding:14px 24px;border-bottom:4px solid #FF741B">' +
    '<img src="' + CONFIG.APP_URL + '/logo.png" alt="Elec Habitat" width="200" style="display:block;border:0;max-width:200px;height:auto"></div>' +
    '<div style="padding:24px;color:#1F2238;font-size:15px;line-height:1.5">' + corpsHtml +
    (lien ? '<p style="margin-top:24px"><a href="' + lien + '" style="background:#FF741B;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block;font-weight:bold">' +
      (libelleBouton || 'Ouvrir dans l\'appli') + '</a></p>' : '') +
    '</div><div style="padding:12px 24px;font-size:12px;color:#7A7E94;border-top:1px solid #E1E3EE">' +
    'Mail automatique · Appli Elec Habitat par So Conseiller</div></div></div>';
}

function texteEnHtml_(t) {
  return echapper_(t).replace(/\n/g, '<br>');
}

/** Répartit les destinataires entre mail et notification selon le choix fait dans les Réglages.
 *  « Notification seule » : les personnes qui n'ont activé les notifications sur aucun appareil
 *  reçoivent quand même le mail, pour que personne ne passe à côté. */
function repartir_(m, toCsv) {
  const emails = String(toCsv || '').split(',').map(function (e) { return e.trim(); }).filter(Boolean);
  const canal = m.push === 'non' ? 'mail' : m.push === 'seule' ? 'notif' : 'les2';
  if (canal === 'mail') return { mail: emails.join(','), push: '' };
  if (canal === 'les2') return { mail: emails.join(','), push: emails.join(',') };
  const equipes = {};
  if (compteFirebase_()) all_('Appareils').forEach(function (a) { equipes[String(a.email).toLowerCase()] = true; });
  return {
    mail: emails.filter(function (e) { return !equipes[e.toLowerCase()]; }).join(','),
    push: emails.filter(function (e) { return equipes[e.toLowerCase()]; }).join(',')
  };
}

function envoyer_(m, vars, cleRelance) {
  const reg = lireReglages_();
  if (moduleCoupe_('mails', m.cle, reg)) return;
  const to = destinataires_(m, vars);
  let sujet = remplir_(m.objet, vars);
  if (reg.modeTest === 'oui') sujet = '[TEST] ' + sujet;
  const corps = remplir_(m.texte, vars);
  const pieces = (['a_facturer', 'pv_reserves', 'pv_signe'].indexOf(m.cle) >= 0 && vars._id) ? piecesPV_(vars._id) : { blobs: [], liens: [] };
  const docsHtml = pieces.liens.length
    ? '<p style="margin-top:16px"><strong>Documents du PV</strong><br>' + pieces.liens.map(function (x) {
      return '<a href="' + x.lien + '" style="color:#222468">' + echapper_(x.nom) + '</a>';
    }).join('<br>') + '</p>' : '';
  const qui = repartir_(m, to);
  let resultat = qui.mail ? 'envoyé' : 'notification seule';
  if (qui.mail) {
    try {
      const mail = {
        to: qui.mail, subject: sujet, body: corps + '\n\n' + vars.lien,
        htmlBody: gabaritHtml_(texteEnHtml_(corps) + docsHtml, vars.lien), name: NOM_APPLI
      };
      if (pieces.blobs.length) mail.attachments = pieces.blobs;
      MailApp.sendEmail(avecReponse_(mail));
    } catch (e) {
      resultat = 'erreur : ' + e;
    }
  }
  if (m.sms === 'oui') resultat += smsPourAdresses_(to, sujet, vars.lien);
  if (qui.push) resultat += pushPourAdresses_(qui.push, sujet, corps, vars.lien);
  insert_('Journal', { date: horodatage_(new Date()), relance: m.cle, dossierId: vars._id || '', destinataires: to, resultat: resultat });
  if (cleRelance) marquerRelance_(cleRelance, jour_(new Date()));
}

/** Mail envoyé tout de suite (nouvelle commande, facture demandée, chantier terminé) */
function envoyerMaintenant_(cle, vars, dossierId, cleRelance) {
  const m = configMail_(cle);
  if (!m || m.active !== 'oui') return;
  envoyer_(m, vars, cleRelance);
}

function etatRelances_() {
  const out = {};
  all_('Relances').forEach(function (r) { out[r.cle] = r.dernierEnvoi; });
  return out;
}

function marquerRelance_(cle, date) {
  if (trouver_('Relances', 'cle', cle)) update_('Relances', 'cle', cle, { dernierEnvoi: date });
  else insert_('Relances', { cle: cle, dernierEnvoi: date });
}

function resetRelance_(cle) {
  if (trouver_('Relances', 'cle', cle)) update_('Relances', 'cle', cle, { dernierEnvoi: '' });
}

/** Liste de ce qui est « dû » pour une relance donnée, à une date donnée */
function elementsDus_(cle, today) {
  const m = configMail_(cle);
  const delai = Number(m.delaiJours || 0);
  const dossiers = all_('Dossiers');
  const parId = {};
  dossiers.forEach(function (d) { parId[d.id] = d; });
  const ouvert = function (d) { return d && ['facture', 'refuse', 'ignore'].indexOf(d.etape) < 0; };
  const out = [];

  if (cle === 'devis_a_faire') {
    dossiers.forEach(function (d) {
      if (d.etape === 'devis_a_faire' && d.dateRdv && jour_(ajouterJours_(d.dateRdv, delai)) <= today) {
        out.push({ key: cle + '|' + d.id, vars: varsDossier_(d) });
      }
    });
  } else if (cle === 'sav_relance') {
    all_('Sav').forEach(function (s) {
      if (s.statut === 'a_traiter' && s.creeLe && jour_(ajouterJours_(jour_(s.creeLe), delai)) <= today) {
        out.push({ key: cle + '|' + s.id, vars: varsSav_(s) });
      }
    });
  } else if (cle === 'relance_client') {
    dossiers.forEach(function (d) {
      if (d.etape === 'devis_envoye' && d.prochaineRelance && d.prochaineRelance <= today) {
        out.push({ key: cle + '|' + d.id, vars: varsDossier_(d) });
      }
    });
  } else if (cle === 'commande_materiel') {
    dossiers.forEach(function (d) {
      if (d.etape === 'commande' && d.dateValidation && jour_(ajouterJours_(d.dateValidation, delai)) <= today) {
        out.push({ key: cle + '|' + d.id, vars: varsDossier_(d) });
      }
    });
  } else if (cle === 'materiel_demande') {
    all_('Commandes').forEach(function (c) {
      const d = parId[c.dossierId];
      if (ouvert(d) && c.statut === 'demandee' && c.dateDemande && jour_(ajouterJours_(c.dateDemande, delai)) <= today) {
        const v = varsDossier_(d, c);
        v.demande_par = c.demandePar || '';
        v.liste_materiel = c.demande || '';
        out.push({ key: cle + '|' + c.id, vars: v });
      }
    });
  } else if (cle === 'livraison') {
    // Prévenir X jours avant la livraison (0 = le jour même). Un seul mail par livraison ;
    // si le jour prévu n'est pas un jour d'envoi, le mail part au premier jour d'envoi suivant.
    const limite = jour_(ajouterJours_(today, Math.max(0, delai)));
    all_('Commandes').forEach(function (c) {
      const d = parId[c.dossierId];
      if (ouvert(d) && c.dateLivraison && c.dateLivraison >= today && c.dateLivraison <= limite && c.receptionStatut !== 'conforme') {
        const v = varsDossier_(d, c);
        v.quand = quand_(today, c.dateLivraison);
        out.push({ key: cle + '|' + c.id, vars: v, unique: true });
      }
    });
  } else if (cle === 'reception') {
    all_('Commandes').forEach(function (c) {
      const d = parId[c.dossierId];
      if (ouvert(d) && c.receptionStatut !== 'conforme' && c.dateLivraison &&
          jour_(ajouterJours_(c.dateLivraison, delai)) <= today) {
        out.push({ key: cle + '|' + c.id, vars: varsDossier_(d, c) });
      }
    });
  } else if (cle === 'facture_inter') {
    all_('Factures').forEach(function (f) {
      const d = parId[f.dossierId];
      if (d && f.type === 'intermediaire' && f.faite !== 'oui' && jour_(ajouterJours_(f.dateDemande, delai)) <= today) {
        const v = varsDossier_(d);
        v.pourcentage = f.pourcentage;
        v.commentaire = f.commentaire;
        out.push({ key: cle + '|' + f.id, vars: v });
      }
    });
  } else if (cle === 'a_facturer') {
    dossiers.forEach(function (d) {
      if (d.etape === 'termine' && d.dateFinChantier && jour_(ajouterJours_(d.dateFinChantier, delai)) <= today) {
        out.push({ key: cle + '|' + d.id, vars: varsDossier_(d) });
      }
    });
  }
  return out;
}

function lancerRelances_(now) {
  const today = jour_(now);
  const heure = Number(Utilities.formatDate(now, tz_(), 'H'));
  let jourSemaine = now.getDay();
  jourSemaine = jourSemaine === 0 ? 7 : jourSemaine;
  const etat = etatRelances_();

  const reg = lireReglages_();
  all_('Mails').forEach(function (m) {
    if (m.active !== 'oui' || m.heure === '' || MAILS_IMMEDIATS.indexOf(m.cle) >= 0) return;
    if (moduleCoupe_('mails', m.cle, reg)) return;
    if (Number(m.heure) !== heure) return;
    const jours = String(m.jours || '').split(',').map(function (x) { return x.trim(); });
    if (jours.indexOf(String(jourSemaine)) < 0) return;

    if (m.cle === 'recap') {
      if (etat.recap !== today) envoyerRecap_(m, today);
      return;
    }
    if (m.cle === 'avancement') {
      if (etat.avancement !== today) envoyerAvancement_(m, today);
      return;
    }
    if (m.cle === 'presence') {
      envoyerRappelsPresence_(m, today, etat);
      return;
    }
    const rythme = Math.max(1, Number(m.rythmeJours || 1));
    elementsDus_(m.cle, today).forEach(function (it) {
      const last = etat[it.key];
      if (it.unique) {
        if (!last) envoyer_(m, it.vars, it.key);
        return;
      }
      if (!last || ecartJours_(last, today) >= rythme) envoyer_(m, it.vars, it.key);
    });
  });
}

/** Mail récapitulatif : tout ce qui reste à faire, étape par étape */
function envoyerRecap_(m, today) {
  const reg = lireReglages_();
  const dossiers = all_('Dossiers');
  const parId = {};
  dossiers.forEach(function (d) { parId[d.id] = d; });
  const nom = function (d) { return echapper_(d.client || d.titreRdv || d.id); };
  const lien = function (d) { return CONFIG.APP_URL + '/?depuis=mail#/dossier/' + d.id; };
  const ligne = function (d, extra) {
    return '<li><a href="' + lien(d) + '" style="color:#222468">' + nom(d) + '</a>' + (extra ? ' – ' + echapper_(extra) : '') + '</li>';
  };
  const sections = [];
  const bloc = function (titre, items) {
    if (items.length) sections.push('<h3 style="font-size:15px;margin:20px 0 6px;color:#222468">' + titre + ' (' + items.length + ')</h3><ul style="margin:0;padding-left:18px">' + items.join('') + '</ul>');
  };
  bloc('Devis à faire', dossiers.filter(function (d) { return d.etape === 'devis_a_faire'; })
    .map(function (d) { return ligne(d, 'rdv du ' + formatFr_(d.dateRdv)); }));
  bloc('Clients à relancer', dossiers.filter(function (d) { return d.etape === 'devis_envoye' && d.prochaineRelance <= today; })
    .map(function (d) { return ligne(d, 'devis ' + d.numDevis + ', relance prévue le ' + formatFr_(d.prochaineRelance)); }));
  const avecMateriel = moduleActif_('materiel', reg);
  if (avecMateriel) bloc('Matériel à commander', dossiers.filter(function (d) { return d.etape === 'commande'; })
    .map(function (d) { return ligne(d, 'validé le ' + formatFr_(d.dateValidation)); }));
  const cmd = !avecMateriel ? [] : all_('Commandes').filter(function (c) { const d = parId[c.dossierId]; return d && ['facture', 'refuse', 'ignore'].indexOf(d.etape) < 0; });
  bloc('Matériel demandé par les techniciens', cmd.filter(function (c) { return c.statut === 'demandee'; })
    .map(function (c) { return ligne(parId[c.dossierId], (c.demandePar ? c.demandePar + ' : ' : '') + String(c.demande || '').replace(/\n/g, ', ').slice(0, 120)); }));
  bloc('Réceptions non conformes', cmd.filter(function (c) { return c.receptionStatut === 'non_conforme'; })
    .map(function (c) { return ligne(parId[c.dossierId], c.fournisseur + (c.receptionCommentaire ? ' – ' + c.receptionCommentaire : '')); }));
  bloc('Réceptions à valider', cmd.filter(function (c) {
    return ['', 'partielle'].indexOf(c.receptionStatut) >= 0 && c.dateLivraison && c.dateLivraison <= today;
  }).map(function (c) { return ligne(parId[c.dossierId], c.fournisseur + ', attendu le ' + formatFr_(c.dateLivraison)); }));
  bloc('Livraisons à venir', cmd.filter(function (c) { return c.dateLivraison > today && c.receptionStatut !== 'conforme'; })
    .sort(function (a, b) { return a.dateLivraison < b.dateLivraison ? -1 : 1; })
    .map(function (c) { return ligne(parId[c.dossierId], c.fournisseur + ', le ' + formatFr_(c.dateLivraison)); }));
  bloc('Chantiers à planifier', dossiers.filter(function (d) { return ['commande', 'materiel'].indexOf(d.etape) >= 0 && !d.dateDebut; })
    .map(function (d) { return ligne(d, d.chantier); }));
  bloc('Chantiers en cours', dossiers.filter(function (d) { return d.etape === 'en_cours'; })
    .map(function (d) { return ligne(d, (d.chantier || '') + ' – ' + (d.avancement || 0) + ' %'); }));
  const congesAttente = !moduleActif_('conges', reg) ? [] : all_('Conges').filter(function (c) { return c.statut === 'demande'; });
  if (congesAttente.length) {
    sections.push('<h3 style="font-size:15px;margin:20px 0 6px;color:#222468">Demandes d\'absence à valider (' + congesAttente.length + ')</h3><ul style="margin:0;padding-left:18px">' +
      congesAttente.map(function (c) { return '<li>' + echapper_(nomUtilisateur_(c.email)) + ' – ' + echapper_(c.motif) + ' ' + echapper_(libellePeriodeConge_(c)) + '</li>'; }).join('') + '</ul>');
  }
  const fac = all_('Factures').filter(function (f) { return f.faite !== 'oui' && f.faite !== 'sans' && parId[f.dossierId]; });
  bloc('Factures à faire', fac.map(function (f) {
    return ligne(parId[f.dossierId], f.type === 'finale' ? 'facture finale' : 'facture intermédiaire ' + f.pourcentage + ' %');
  }));

  const intro = texteEnHtml_(remplir_(m.texte, { entreprise: reg.entreprise || '' }));
  const corps = intro + (sections.length ? sections.join('') : '<p>Rien en attente. Bravo !</p>');
  const to = destinataires_(m);
  let sujet = remplir_(m.objet, { entreprise: reg.entreprise || '' });
  if (reg.modeTest === 'oui') sujet = '[TEST] ' + sujet;
  const qui = repartir_(m, to);
  let resultat = qui.mail ? 'envoyé' : 'notification seule';
  try {
    if (qui.mail) MailApp.sendEmail(avecReponse_({ to: qui.mail, subject: sujet, htmlBody: gabaritHtml_(corps, CONFIG.APP_URL, 'Ouvrir l\'appli'), name: NOM_APPLI }));
    if (qui.push) pushPourAdresses_(qui.push, sujet, m.push === 'seule' ? 'Ouvrez l\'appli pour voir ce qui reste à faire.' : 'Le récapitulatif de ce qui reste à faire est dans votre boîte mail.', CONFIG.APP_URL);
  } catch (e) {
    resultat = 'erreur : ' + e;
  }
  insert_('Journal', { date: horodatage_(new Date()), relance: 'recap', dossierId: '', destinataires: to, resultat: resultat });
  marquerRelance_('recap', today);
}

/** Bouton « Envoyer un mail de test » */
function mailTest_(cle, user) {
  const m = configMail_(cle);
  if (!m) throw erreur_('Relance inconnue.');
  const reg = lireReglages_();
  const to = reg.modeTest === 'oui' ? (reg.emailTest || user.email) : user.email;
  if (cle === 'recap' || cle === 'avancement') {
    const copieRecap = JSON.parse(JSON.stringify(m));
    copieRecap.destinataires = to;
    const avant = etatRelances_()[cle];
    if (cle === 'recap') envoyerRecap_(copieRecap, jour_(new Date()));
    else envoyerAvancement_(copieRecap, jour_(new Date()));
    marquerRelance_(cle, avant || '');
    return;
  }
  const exemple = {
    entreprise: reg.entreprise || '', client: 'Client Exemple', numero_devis: 'D-0001',
    date_rdv: formatFr_(jour_(new Date())), numero_commande: 'CMD-0001', date_validation: formatFr_(jour_(new Date())),
    chantier: 'Chantier Exemple', avancement: '40', prochaine_relance: formatFr_(jour_(new Date())),
    fournisseur: 'Fournisseur Exemple', date_livraison: formatFr_(jour_(ajouterJours_(new Date(), 1))),
    pourcentage: '30', commentaire: 'Commentaire exemple', quand: 'demain', reception: 'pas encore réceptionné',
    receptionne_par: 'Technicien Exemple', numero_bl: 'BL-0001', pv: 'avec réserves', lieu: 'Dax', zone: 'Zone 2 (10 à 20 km)',
    reserves: 'Prise de la cuisine à reprendre', demande_par: 'Technicien Exemple',
    liste_materiel: '2 disjoncteurs 16 A\n1 interrupteur différentiel 40 A 30 mA\n25 m de câble R2V 3G2,5',
    description_ts: 'Ajout de deux prises dans la cuisine', estimation_ts: '350 € HT',
    prenom: (user.nom || '').split(' ')[0] || 'Paul', date: formatFr_(jour_(new Date())),
    technicien: 'Technicien Exemple', motif: 'Congés payés', periode: 'du 22/12 au 02/01', decision: 'acceptée',
    reponse: 'Bonnes fêtes !', phrase_conges: reg.phraseConges || '', changement: 'Le 12/11 a été déplacé au 14/11.',
    auteur: 'Paul Dufau', message: 'Gaines passées au rez-de-chaussée, je finis le tableau demain.',
    _techniciens: '', lien: CONFIG.APP_URL, _id: ''
  };
  MailApp.sendEmail(avecReponse_({
    to: to, subject: '[ESSAI] ' + remplir_(m.objet, exemple), body: remplir_(m.texte, exemple),
    htmlBody: gabaritHtml_(texteEnHtml_(remplir_(m.texte, exemple)), CONFIG.APP_URL), name: NOM_APPLI
  }));
}

/* ==================================================================
 * 8 bis. LOCALISATION DES CHANTIERS ET ZONES DE TRAJET
 * ================================================================== */

/** Coordonnées d'une adresse (service Google Maps) ; null si introuvable */
function geocoder_(adresse) {
  const a = String(adresse || '').trim();
  if (!a) return null;
  const res = Maps.newGeocoder().setRegion('fr').setLanguage('fr').geocode(a);
  if (!res || res.status !== 'OK' || !res.results || !res.results.length) return null;
  const loc = res.results[0].geometry.location;
  return { lat: Math.round(loc.lat * 1e6) / 1e6, lng: Math.round(loc.lng * 1e6) / 1e6, adresse: res.results[0].formatted_address };
}

/** Adresse d'un point GPS (service Google Maps) ; '' si introuvable */
function adresseDePosition_(lat, lng) {
  try {
    const res = Maps.newGeocoder().setRegion('fr').setLanguage('fr').reverseGeocode(lat, lng);
    if (!res || res.status !== 'OK' || !res.results || !res.results.length) return '';
    // On préfère une vraie adresse (numéro et rue) ; sinon la première réponse
    const precise = res.results.filter(function (r) { return (r.types || []).some(function (t) { return t === 'street_address' || t === 'premise'; }); })[0];
    return String((precise || res.results[0]).formatted_address || '').replace(/, France$/, '');
  } catch (e) {
    Logger.log('Adresse de la position : ' + e);
    return '';
  }
}

/** Met à jour le point de départ des trajets à partir de son adresse */
function majDepart_(adresse) {
  const g = geocoder_(adresse);
  if (!g) throw erreur_('Adresse du point de départ introuvable : ' + adresse);
  update_('Reglages', 'cle', 'departLat', { valeur: String(g.lat) });
  update_('Reglages', 'cle', 'departLng', { valeur: String(g.lng) });
  CACHE_ = {};
}

/** Distance à vol d'oiseau en km (arrondie au dixième) */
function distanceKm_(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

/** Distance depuis le point de départ (réglages) ; null si un point manque */
function distanceDepart_(lat, lng) {
  const reg = lireReglages_();
  const dl = Number(reg.departLat), dg = Number(reg.departLng);
  if (!isFinite(lat) || !isFinite(lng) || !dl || !dg || (!lat && !lng)) return null;
  return distanceKm_(dl, dg, lat, lng);
}

/**
 * Zones de trajet, d'après le réglage « 1A:5,1B:10,2:20… » → [{ nom: '1A', min: 0, max: 5 }, …].
 * Un réglage sans noms (« 10,20,30 ») donne les zones 1, 2, 3.
 */
function zonesTrajet_(texte) {
  const out = [];
  String(texte !== undefined ? texte : (lireReglages_().zones || REGLAGES_DEFAUT.zones)).split(',').forEach(function (x, i) {
    const p = String(x).trim().split(':');
    if (!p[0]) return;
    const nom = p.length > 1 ? p[0].trim().toUpperCase() : String(i + 1);
    const max = Number(String(p.length > 1 ? p[1] : p[0]).trim().replace(',', '.'));
    out.push({ nom: nom, min: out.length ? out[out.length - 1].max : 0, max: max });
  });
  return out;
}

/** Zone d'un trajet : nom de la zone ('1A', '2'…) ou 'GD' (grand déplacement, au-delà de la dernière zone) */
function zonePour_(km) {
  if (km === null || km === undefined || km === '' || !isFinite(Number(km))) return '';
  const z = zonesTrajet_();
  for (let i = 0; i < z.length; i++) if (Number(km) <= z[i].max) return z[i].nom;
  return 'GD';
}

function libelleZone_(nom) {
  if (!nom) return '';
  const z = zonesTrajet_();
  if (nom === 'GD') return 'Grand déplacement (plus de ' + (z.length ? z[z.length - 1].max : 0) + ' km)';
  const t = z.filter(function (x) { return x.nom === nom; })[0];
  return t ? 'Zone ' + t.nom + ' (' + String(t.min).replace('.', ',') + ' à ' + String(t.max).replace('.', ',') + ' km)' : 'Zone ' + nom;
}

function poserPosition_(id, lat, lng, lieu) {
  const km = distanceDepart_(lat, lng);
  const patch = { lat: String(lat), lng: String(lng), distanceKm: km === null ? '' : String(km), zone: zonePour_(km) };
  if (lieu !== undefined) patch.lieu = lieu;
  majDossier_(id, patch);
  return patch;
}

/** Localise un dossier à partir de son adresse ; renvoie false si l'adresse est introuvable */
function localiserParAdresse_(id, adresse) {
  if (!String(adresse || '').trim()) return false;
  const g = geocoder_(adresse);
  if (!g) return false;
  poserPosition_(id, g.lat, g.lng);
  return true;
}

/**
 * Localisation d'un chantier :
 *  - d.mode = 'adresse' : l'adresse saisie à la main est cherchée sur la carte ;
 *  - d.mode = 'gps' : la position du téléphone (sur place) est enregistrée.
 */
function localiserChantier_(d, user) {
  const dos = dossierOuErreur_(d.id);
  if (!estAdmin_(user) && !estChantier_(dos)) throw erreur_('Ce dossier n\'est pas encore un chantier.');
  let p;
  if (d.mode === 'gps') {
    const lat = Number(d.lat), lng = Number(d.lng);
    if (!isFinite(lat) || !isFinite(lng) || (!lat && !lng)) throw erreur_('Position du téléphone non reçue.');
    // Le lieu du chantier prend l'adresse retrouvée à partir de la position du téléphone
    const adresse = String(d.adresse || '').trim() || adresseDePosition_(lat, lng) ||
      ('Position GPS ' + String(lat).replace('.', ',') + ' / ' + String(lng).replace('.', ','));
    p = poserPosition_(dos.id, lat, lng, adresse);
    p.lieu = adresse;
    log_(dos.id, user, 'Position du chantier enregistrée sur place', adresse + (p.distanceKm ? ' – ' + p.distanceKm + ' km, ' + libelleZone_(p.zone) : ''));
  } else {
    const adresse = String(d.adresse || '').trim();
    if (!adresse) throw erreur_('Indiquez l\'adresse du chantier.');
    const g = geocoder_(adresse);
    if (!g) throw erreur_('Adresse introuvable sur la carte. Vérifiez la commune ou utilisez la position du téléphone sur place.');
    p = poserPosition_(dos.id, g.lat, g.lng, adresse);
    log_(dos.id, user, 'Adresse du chantier', adresse + (p.distanceKm ? ' – ' + p.distanceKm + ' km, ' + libelleZone_(p.zone) : ''));
  }
  return p;
}

/** Recalcule distances et zones (après un changement de point de départ ou de zones) */
function recalculerDistances_() {
  CACHE_ = {};
  all_('Dossiers').forEach(function (d) {
    if (!d.lat || !d.lng) return;
    const km = distanceDepart_(Number(d.lat), Number(d.lng));
    update_('Dossiers', 'id', d.id, { distanceKm: km === null ? '' : String(km), zone: zonePour_(km) });
  });
  all_('Pointages').forEach(function (p) {
    let lieux = [];
    try { lieux = JSON.parse(p.lieux || '[]'); } catch (e) { lieux = []; }
    let max = null;
    lieux.forEach(function (l) {
      if (l.lat && l.lng) { l.km = distanceDepart_(Number(l.lat), Number(l.lng)); }
      if (l.km !== null && l.km !== undefined && l.km !== '' && (max === null || Number(l.km) > max)) max = Number(l.km);
    });
    update_('Pointages', 'id', p.id, { lieux: JSON.stringify(lieux), distanceKm: max === null ? '' : String(max), zone: zonePour_(max) });
  });
}

/* ==================================================================
 * 8 ter. PRÉSENCES ET TRAJETS DES TECHNICIENS
 * ================================================================== */

function utilisateur_(email) {
  return all_('Utilisateurs').filter(function (u) { return u.email === String(email || '').toLowerCase(); })[0] || null;
}
function nomUtilisateur_(email) {
  const u = utilisateur_(email);
  return u ? (u.nom || u.email) : String(email || '');
}
function prenomDe_(email) {
  const u = utilisateur_(email);
  return u && u.nom ? u.nom.split(' ')[0] : String(email || '').split('@')[0];
}
function techniciensActifs_() {
  return all_('Utilisateurs').filter(function (u) { return u.role === 'technicien' && u.actif !== 'non'; });
}

/**
 * Présence d'un jour :
 * d = { date, email (admin seulement), statut: present|absent, motif, commentaire,
 *       lieux: [{ dossierId } | { libelle, adresse } | { libelle, lat, lng }] }
 * La zone du jour est celle du lieu le plus éloigné du point de départ.
 */
function enregistrerPointage_(d, user) {
  const admin = estAdmin_(user);
  const email = String(admin && d.email ? d.email : user.email).toLowerCase();
  if (!utilisateur_(email)) throw erreur_('Personne inconnue : ' + email);
  const date = String(d.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw erreur_('Indiquez la date.');
  const today = jour_(new Date());
  if (date > today) throw erreur_('On ne peut pas déclarer une journée à venir.');
  if (!admin && ecartJours_(date, today) > 31) throw erreur_('Plus d\'un mois : demandez à l\'administrateur de corriger.');
  const statut = d.statut === 'absent' ? 'absent' : 'present';
  const lieux = [];
  let max = null;
  if (statut === 'present') {
    (d.lieux || []).forEach(function (l) {
      const out = { dossierId: '', libelle: '', lat: '', lng: '', km: '', temps: '', heures: '', type: '' };
      // Temps passé sur ce lieu : journée, matin, après-midi ou nombre d'heures
      out.temps = ['journee', 'matin', 'apres_midi', 'heures'].indexOf(l.temps) >= 0 ? l.temps : 'journee';
      out.heures = String(heuresLieu_(out.temps, l.heures));
      if (l.type === 'atelier' || l.type === 'depot') {
        // Atelier / dépôt : pas de zone ni de trajet ; on peut indiquer le chantier pour lequel on travaille (heures comptées sur lui)
        const pour = l.dossierId ? trouver_('Dossiers', 'id', l.dossierId) : null;
        out.type = 'atelier';
        if (pour) {
          out.dossierId = pour.id;
          out.libelle = 'Atelier / dépôt – ' + (pour.chantier || pour.client || pour.titreRdv || 'chantier');
        } else {
          out.libelle = 'Atelier / dépôt';
        }
        lieux.push(out);
        return;
      }
      if (l.dossierId) {
        let dos = trouver_('Dossiers', 'id', l.dossierId);
        if (!dos) return;
        if ((!dos.lat || !dos.lng) && dos.lieu) {
          try { localiserParAdresse_(dos.id, dos.lieu); dos = trouver_('Dossiers', 'id', l.dossierId); } catch (e) { Logger.log(e); }
        }
        out.dossierId = dos.id; out.libelle = dos.chantier || dos.client || dos.titreRdv; out.lat = dos.lat; out.lng = dos.lng;
      } else {
        out.libelle = String(l.libelle || l.adresse || 'Autre lieu').trim();
        if (l.lat && l.lng) { out.lat = String(l.lat); out.lng = String(l.lng); }
        else if (l.adresse) {
          const g = geocoder_(l.adresse);
          if (!g) throw erreur_('Adresse introuvable : ' + l.adresse);
          out.lat = String(g.lat); out.lng = String(g.lng);
        }
      }
      if (out.lat && out.lng) {
        const km = distanceDepart_(Number(out.lat), Number(out.lng));
        out.km = km === null ? '' : km;
        if (km !== null && (max === null || km > max)) max = km;
      }
      lieux.push(out);
    });
    if (!lieux.length) throw erreur_('Indiquez au moins un chantier ou un lieu.');
    if (lieux.some(function (l) { return !(Number(l.heures) > 0); })) throw erreur_('Indiquez le nombre d\'heures passées.');
    const total = lieux.reduce(function (t, l) { return t + Number(l.heures); }, 0);
    if (total > 14) throw erreur_('Plus de 14 heures dans la journée : vérifiez les temps indiqués.');
  } else if (!d.motif) {
    throw erreur_('Indiquez le motif de l\'absence.');
  }
  const ligne = {
    date: date, email: email, statut: statut, motif: statut === 'absent' ? String(d.motif || '') : '',
    lieux: JSON.stringify(lieux), distanceKm: max === null ? '' : String(max), zone: zonePour_(max),
    commentaire: String(d.commentaire || ''), saisiPar: user.nom || user.email, majLe: horodatage_(new Date())
  };
  const existant = all_('Pointages').filter(function (p) { return p.email === email && p.date === date; })[0];
  // Chantiers à recalculer : ceux d'avant et ceux de maintenant
  const touches = {};
  lieux.forEach(function (l) { if (l.dossierId) touches[l.dossierId] = true; });
  if (existant) {
    try { JSON.parse(existant.lieux || '[]').forEach(function (l) { if (l.dossierId) touches[l.dossierId] = true; }); } catch (e) { /* ancien format */ }
    update_('Pointages', 'id', existant.id, ligne);
  } else { ligne.id = nouvelId_('T'); ligne.demo = 'non'; insert_('Pointages', ligne); }
  CACHE_ = {};
  Object.keys(touches).forEach(function (id) { try { majTemps_(id); } catch (e) { Logger.log('Temps : ' + e); } });
  return { zone: ligne.zone, distanceKm: ligne.distanceKm };
}

function supprimerPointage_(d, user) {
  const p = trouver_('Pointages', 'id', d.id);
  if (!p) throw erreur_('Journée introuvable.');
  delete_('Pointages', 'id', p.id);
}

/** Relevé des trajets en PDF : un technicien (ou tous), jour par jour, sur une période */
function trajetsPdf_(d, user) {
  const admin = estAdmin_(user);
  const du = String(d.du || '').slice(0, 10), au = String(d.au || '').slice(0, 10);
  if (!du || !au || au < du) throw erreur_('Indiquez une période valide.');
  if (ecartJours_(du, au) > 400) throw erreur_('Période trop longue (400 jours au maximum).');
  let emails;
  if (!admin) emails = [user.email];
  else if (d.email) emails = [String(d.email).toLowerCase()];
  else emails = techniciensActifs_().map(function (u) { return u.email; });
  if (!emails.length) throw erreur_('Aucun technicien à éditer.');
  const reg = lireReglages_();
  const pointages = all_('Pointages');
  const conges = all_('Conges').filter(function (c) { return c.statut === 'accepte'; });
  const zonesOrdre = zonesTrajet_().map(function (z) { return z.nom; }).concat(['GD']);
  const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const e = echapper_;
  const css = 'body{font-family:Arial,Helvetica,sans-serif;color:#1F2238;font-size:10.5pt}' +
    'h1{font-size:16pt;color:#222468;margin:0}h2{font-size:13pt;color:#222468;margin:22px 0 6px;border-bottom:2px solid #FF741B;padding-bottom:4px}' +
    '.bandeau{background:#222468;color:#fff;padding:12px 16px;border-bottom:4px solid #FF741B}.bandeau h1{color:#fff}' +
    '.sous{font-size:9.5pt;color:#555;margin:6px 0 0}table{width:100%;border-collapse:collapse;margin-top:6px}' +
    'th{background:#EEF0F8;color:#222468;text-align:left;font-size:9pt;padding:5px 6px;border:1px solid #D5D8E6}' +
    'td{padding:4px 6px;border:1px solid #D5D8E6;font-size:9.5pt;vertical-align:top}.we td{color:#999}.abs td{background:#FFF4EC}' +
    '.tot td{font-weight:bold;background:#F6F7FB}.saut{page-break-before:always}';
  let html = '<html><head><meta charset="utf-8"><style>' + css + '</style></head><body>';
  emails.forEach(function (email, idx) {
    const u = utilisateur_(email) || { nom: email };
    const parZone = {}; zonesOrdre.forEach(function (z) { parZone[z] = 0; });
    let presents = 0, sansLieu = 0;
    const absences = {};
    const lignes = [];
    for (let j = du, n = 0; j <= au && n < 401; j = jour_(ajouterJours_(j, 1)), n++) {
      const dt = ajouterJours_(j, 0);
      const js = dt.getDay();
      const p = pointages.filter(function (x) { return x.email === email && x.date === j; })[0];
      const cg = conges.filter(function (c) { return c.email === email && c.dateDebut <= j && c.dateFin >= j; })[0];
      const weekend = js === 0 || js === 6;
      if (!p && weekend) continue;
      let pres = '', lieu = '', km = '', zone = '', cls = '';
      if (p && p.statut === 'present') {
        presents++;
        pres = 'Présent';
        let ls = [];
        try { ls = JSON.parse(p.lieux || '[]'); } catch (er) { ls = []; }
        lieu = ls.map(function (l) {
          return e(l.libelle || '') + (l.km !== '' && l.km !== undefined ? ' (' + String(l.km).replace('.', ',') + ' km)' : '') +
            (l.heures ? ' · ' + String(Math.round(Number(l.heures) * 10) / 10).replace('.', ',') + ' h' : '');
        }).join('<br>');
        km = p.distanceKm ? String(p.distanceKm).replace('.', ',') : '';
        zone = p.zone ? (p.zone === 'GD' ? 'GD' : 'Zone ' + p.zone) : '';
        if (p.zone) parZone[p.zone] = (parZone[p.zone] || 0) + 1; else sansLieu++;
        if (p.commentaire) lieu += '<br><i>' + e(p.commentaire) + '</i>';
      } else if (p && p.statut === 'absent') {
        pres = 'Absent'; lieu = e(p.motif || ''); cls = 'abs';
        absences[p.motif || 'Autre'] = (absences[p.motif || 'Autre'] || 0) + 1;
      } else if (cg) {
        pres = 'Absent'; lieu = e(cg.motif) + ' (validé)'; cls = 'abs';
        absences[cg.motif] = (absences[cg.motif] || 0) + 1;
      } else {
        pres = '<span style="color:#B8352B">Non déclaré</span>';
      }
      lignes.push('<tr class="' + (weekend ? 'we ' : '') + cls + '"><td>' + JOURS[js] + ' ' + formatFr_(j) + '</td><td>' + pres + '</td><td>' + lieu + '</td><td style="text-align:right">' + km + '</td><td>' + zone + '</td></tr>');
    }
    html += (idx ? '<div class="saut"></div>' : '') +
      '<div class="bandeau"><h1>' + e(reg.entreprise || NOM_APPLI) + ' · Relevé des trajets</h1></div>' +
      '<h2>' + e(u.nom || email) + '</h2>' +
      '<p class="sous">Période du ' + formatFr_(du) + ' au ' + formatFr_(au) + ' · Distances à vol d\'oiseau depuis : ' + e(reg.departNom || reg.departAdresse || '') +
      ' · Édité le ' + formatFr_(jour_(new Date())) + '</p>' +
      '<table><thead><tr><th style="width:17%">Jour</th><th style="width:13%">Présence</th><th>Chantier(s) / lieu</th><th style="width:9%">Km</th><th style="width:10%">Zone</th></tr></thead><tbody>' +
      (lignes.join('') || '<tr><td colspan="5">Aucune journée sur la période.</td></tr>') + '</tbody></table>' +
      '<h2>Récapitulatif</h2><table><tbody>' +
      zonesOrdre.map(function (z) { return '<tr><td>' + e(libelleZone_(z)) + '</td><td style="text-align:right;width:20%">' + (parZone[z] || 0) + ' jour(s)</td></tr>'; }).join('') +
      (sansLieu ? '<tr><td>Présent, lieu non localisé</td><td style="text-align:right">' + sansLieu + ' jour(s)</td></tr>' : '') +
      Object.keys(absences).map(function (m) { return '<tr><td>Absence : ' + e(m) + '</td><td style="text-align:right">' + absences[m] + ' jour(s)</td></tr>'; }).join('') +
      '<tr class="tot"><td>Jours de présence</td><td style="text-align:right">' + presents + ' jour(s)</td></tr></tbody></table>';
  });
  html += '<p class="sous" style="margin-top:18px">Document généré par l\'appli ' + e(reg.entreprise || NOM_APPLI) + '.</p></body></html>';
  const nom = 'Trajets ' + (emails.length === 1 ? nomUtilisateur_(emails[0]) : 'équipe') + ' ' + du + ' au ' + au + '.pdf';
  const pdf = Utilities.newBlob(html, 'text/html', 'trajets.html').getAs('application/pdf').setName(nom);
  // Copie rangée dans Google Drive (dossier « Trajets »)
  try {
    const root = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER_ID'));
    const it = root.getFoldersByName('Trajets');
    (it.hasNext() ? it.next() : root.createFolder('Trajets')).createFile(pdf);
  } catch (er) { Logger.log('Copie Drive : ' + er); }
  return { nom: nom, base64: Utilities.base64Encode(pdf.getBytes()) };
}

/* ==================================================================
 * 8 quater. CONGÉS ET ABSENCES
 * ================================================================== */

const LIB_CRENEAU_CONGE = { journee: 'journée', matin: 'matin', apres_midi: 'après-midi' };

function libellePeriodeConge_(c) {
  const cd = c.creneauDebut && c.creneauDebut !== 'journee' ? ' (' + LIB_CRENEAU_CONGE[c.creneauDebut] + ')' : '';
  const cf = c.creneauFin && c.creneauFin !== 'journee' ? ' (' + LIB_CRENEAU_CONGE[c.creneauFin] + ')' : '';
  if (c.dateDebut === c.dateFin) return 'le ' + formatFr_(c.dateDebut) + cd;
  return 'du ' + formatFr_(c.dateDebut) + cd + ' au ' + formatFr_(c.dateFin) + cf;
}

/** Absent toute la journée (congé validé couvrant le jour entier) ? */
function estAbsentJour_(email, date) {
  return all_('Conges').some(function (c) {
    if (c.email !== email || c.statut !== 'accepte' || c.dateDebut > date || c.dateFin < date) return false;
    if (date === c.dateDebut && c.creneauDebut && c.creneauDebut !== 'journee') return false;
    if (date === c.dateFin && c.dateFin !== c.dateDebut && c.creneauFin && c.creneauFin !== 'journee') return false;
    return true;
  });
}

function varsConge_(c) {
  const reg = lireReglages_();
  return {
    entreprise: reg.entreprise || '', technicien: nomUtilisateur_(c.email), prenom: prenomDe_(c.email), motif: c.motif || '',
    periode: libellePeriodeConge_(c), commentaire: c.commentaire || '', reponse: c.reponse || '',
    decision: c.statut === 'accepte' ? 'acceptée' : c.statut === 'refuse' ? 'refusée' : 'en attente',
    phrase_conges: reg.phraseConges || '', lien: CONFIG.APP_URL + '/?depuis=mail#/conges', _id: ''
  };
}

/** Envoie un mail configuré à une adresse précise (sans tenir compte des destinataires du réglage) */
function envoyerA_(cle, to, vars, cleRelance) {
  const m = configMail_(cle);
  if (!m || m.active !== 'oui') return;
  const copie = JSON.parse(JSON.stringify(m));
  copie.destinataires = to;
  copie.copieTechniciens = 'non';
  envoyer_(copie, vars, cleRelance);
}

/**
 * Demande d'absence. Un administrateur peut aussi saisir directement une absence validée
 * pour un technicien (d.email + d.valider = true), par exemple le calendrier école d'un apprenti.
 */
function demanderConge_(d, user) {
  const admin = estAdmin_(user);
  const email = String(admin && d.email ? d.email : user.email).toLowerCase();
  if (!utilisateur_(email)) throw erreur_('Personne inconnue.');
  const motifs = String(lireReglages_().motifsAbsence || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  if (!d.motif || (motifs.length && motifs.indexOf(d.motif) < 0)) throw erreur_('Choisissez le motif.');
  const debut = String(d.dateDebut || '').slice(0, 10), fin = String(d.dateFin || d.dateDebut || '').slice(0, 10);
  if (!debut) throw erreur_('Indiquez la date de début.');
  if (fin < debut) throw erreur_('La date de fin est avant la date de début.');
  const c = {
    id: nouvelId_('A'), email: email, motif: d.motif, dateDebut: debut, creneauDebut: LIB_CRENEAU_CONGE[d.creneauDebut] ? d.creneauDebut : 'journee',
    dateFin: fin, creneauFin: LIB_CRENEAU_CONGE[d.creneauFin] ? d.creneauFin : 'journee', commentaire: String(d.commentaire || ''),
    statut: 'demande', dateDemande: jour_(new Date()), demo: 'non'
  };
  if (debut === fin) c.creneauFin = c.creneauDebut;
  if (admin && d.valider) {
    c.statut = 'accepte'; c.decidePar = user.nom || user.email; c.dateDecision = c.dateDemande;
    insert_('Conges', c);
    ecrireCongeAgenda_(c);
    if (email !== user.email) envoyerA_('conge_reponse', email, varsConge_(c));
  } else {
    insert_('Conges', c);
    envoyerMaintenant_('conge_demande', varsConge_(c), '');
  }
  return c.id;
}

/** L'administrateur accepte ou refuse */
function deciderConge_(d, user) {
  const c = trouver_('Conges', 'id', d.id);
  if (!c) throw erreur_('Demande introuvable.');
  if (['accepte', 'refuse'].indexOf(d.decision) < 0) throw erreur_('Choisissez : accepter ou refuser.');
  const patch = { statut: d.decision, decidePar: user.nom || user.email, dateDecision: jour_(new Date()), reponse: String(d.reponse || '') };
  if (c.eventId && d.decision === 'refuse') { effacerEvenement_(c.eventId); patch.eventId = ''; }
  update_('Conges', 'id', c.id, patch);
  const maj = trouver_('Conges', 'id', c.id);
  if (d.decision === 'accepte' && !maj.eventId) ecrireCongeAgenda_(maj);
  envoyerA_('conge_reponse', c.email, varsConge_(trouver_('Conges', 'id', c.id)));
}

/** Retire une demande (le technicien, tant qu'elle n'est pas traitée ; l'administrateur, toujours) */
function annulerConge_(d, user) {
  const c = trouver_('Conges', 'id', d.id);
  if (!c) throw erreur_('Demande introuvable.');
  if (!estAdmin_(user) && (c.email !== user.email || c.statut !== 'demande')) {
    throw erreur_('Cette demande a déjà été traitée : voyez avec l\'administrateur.');
  }
  if (c.eventId) effacerEvenement_(c.eventId);
  delete_('Conges', 'id', c.id);
}

/** Absence validée : un événement « journée entière » dans l'agenda de l'entreprise */
function ecrireCongeAgenda_(c) {
  if (lireReglages_().congesAgenda !== 'oui' || c.demo === 'oui') return;
  try {
    const p = function (s) { const x = String(s).split('-').map(Number); return new Date(x[0], x[1] - 1, x[2]); };
    const finExclue = p(c.dateFin); finExclue.setDate(finExclue.getDate() + 1);
    const ev = agenda_().createAllDayEvent('🌴 ' + nomUtilisateur_(c.email) + ' – ' + c.motif, p(c.dateDebut), finExclue,
      { description: libellePeriodeConge_(c) + (c.commentaire ? '\n' + c.commentaire : '') });
    try { ev.setTag('suiviAffaires', 'conge'); } catch (e) { /* facultatif */ }
    update_('Conges', 'id', c.id, { eventId: ev.getId() });
  } catch (e) { Logger.log('Congé dans l\'agenda : ' + e); }
}

/* ==================================================================
 * 8 quinquies. MAILS DE PRÉSENCE ET D'AVANCEMENT
 * ================================================================== */

/** 15 h (réglable) : chaque technicien qui travaille aujourd'hui et n'a pas encore déclaré sa journée */
function envoyerRappelsPresence_(m, today, etat) {
  techniciensActifs_().forEach(function (u) {
    if (estAbsentJour_(u.email, today)) return;
    if (all_('Pointages').some(function (p) { return p.email === u.email && p.date === today; })) return;
    const cle = 'presence|' + u.email;
    if (etat[cle] === today) return;
    const copie = JSON.parse(JSON.stringify(m));
    copie.destinataires = u.email;
    copie.copieTechniciens = 'non';
    envoyer_(copie, {
      entreprise: lireReglages_().entreprise || '', prenom: (u.nom || '').split(' ')[0] || '', date: formatFr_(today),
      lien: CONFIG.APP_URL + '/?depuis=mail#/journee', _id: ''
    }, cle);
  });
}

/** Mail d'avancement des chantiers (destinataires, jours et heure réglables) */
function envoyerAvancement_(m, today) {
  const reg = lireReglages_();
  const dossiers = all_('Dossiers').filter(function (d) { return ['planifie', 'en_cours'].indexOf(d.etape) >= 0 ||
    (d.etape === 'termine' && d.dateFinChantier && ecartJours_(d.dateFinChantier, today) <= 7); })
    .sort(function (a, b) { return (a.dateDebut || 'z') < (b.dateDebut || 'z') ? -1 : 1; });
  const coms = all_('Commentaires');
  const cmds = all_('Commandes');
  const e = echapper_;
  const lignes = dossiers.map(function (d) {
    const derniers = coms.filter(function (c) { return c.dossierId === d.id && c.texte; }).slice(-1)[0];
    const attente = cmds.filter(function (c) { return c.dossierId === d.id && (c.statut === 'demandee' || (c.dateLivraison && c.receptionStatut !== 'conforme')); }).length;
    const pct = Number(d.avancement) || 0;
    return '<tr><td style="padding:8px 6px;border-bottom:1px solid #E1E3EE;vertical-align:top"><a href="' + CONFIG.APP_URL + '/?depuis=mail#/dossier/' + d.id + '" style="color:#222468;font-weight:bold">' + e(d.chantier || d.client) + '</a>' +
      '<br><span style="color:#7A7E94;font-size:13px">' + e(d.client || '') + (d.lieu ? ' · ' + e(d.lieu) : '') +
      (d.techniciens ? ' · ' + e(d.techniciens.split(',').filter(Boolean).map(prenomDe_).join(', ')) : '') + '</span>' +
      (derniers ? '<br><span style="font-size:13px">« ' + e(String(derniers.texte).slice(0, 160)) + ' » <span style="color:#7A7E94">– ' + e(derniers.auteur) + '</span></span>' : '') +
      (attente ? '<br><span style="font-size:13px;color:#B5530B">' + attente + ' commande(s) de matériel en attente</span>' : '') + '</td>' +
      '<td style="padding:8px 6px;border-bottom:1px solid #E1E3EE;vertical-align:top;width:120px">' +
      '<div style="background:#E8E9F4;border-radius:6px;height:8px;overflow:hidden"><div style="background:#FF741B;height:8px;width:' + pct + '%"></div></div>' +
      '<div style="font-size:13px;margin-top:4px">' + (d.etape === 'termine' ? 'Terminé' : pct + ' %') + '</div></td></tr>';
  });
  const corps = texteEnHtml_(remplir_(m.texte, { entreprise: reg.entreprise || '' })) +
    (lignes.length ? '<table style="width:100%;border-collapse:collapse;margin-top:12px">' + lignes.join('') + '</table>' : '<p>Aucun chantier en cours.</p>');
  const to = destinataires_(m);
  let sujet = remplir_(m.objet, { entreprise: reg.entreprise || '' });
  if (reg.modeTest === 'oui') sujet = '[TEST] ' + sujet;
  const qui = repartir_(m, to);
  let resultat = qui.mail ? 'envoyé' : 'notification seule';
  try {
    if (qui.mail) MailApp.sendEmail(avecReponse_({ to: qui.mail, subject: sujet, htmlBody: gabaritHtml_(corps, CONFIG.APP_URL + '/?depuis=mail#/planning', 'Voir le planning'), name: NOM_APPLI }));
    if (qui.push) pushPourAdresses_(qui.push, sujet, dossiers.length + ' chantier(s) en cours' + (m.push === 'seule' ? ' : le point est dans l\'appli.' : ' : le point est dans votre boîte mail.'), CONFIG.APP_URL + '/?depuis=mail#/planning');
  } catch (er) { resultat = 'erreur : ' + er; }
  insert_('Journal', { date: horodatage_(new Date()), relance: 'avancement', dossierId: '', destinataires: to, resultat: resultat });
  marquerRelance_('avancement', today);
}

/* ==================================================================
 * 8 sexies. SMS (facultatif, compte Brevo)
 * ================================================================== */

/** 06 12 34 56 78 → 33612345678 */
function numeroInternational_(tel) {
  let n = String(tel || '').replace(/[^\d+]/g, '');
  if (n.indexOf('+') === 0) n = n.slice(1);
  else if (n.indexOf('00') === 0) n = n.slice(2);
  else if (n.indexOf('0') === 0) n = '33' + n.slice(1);
  return n.length >= 10 ? n : '';
}

function envoyerSms_(tel, texte) {
  const reg = lireReglages_();
  const num = numeroInternational_(tel);
  if (!num) return 'numéro invalide';
  if (!reg.smsCle) return 'clé SMS manquante';
  const corps = JSON.stringify({
    sender: String(reg.smsExpediteur || 'ElecHabitat').replace(/[^A-Za-z0-9]/g, '').slice(0, 11) || 'ElecHabitat',
    recipient: num, content: String(texte).slice(0, 300), type: 'transactional'
  });
  const opts = { method: 'post', contentType: 'application/json', headers: { 'api-key': reg.smsCle, accept: 'application/json' }, payload: corps, muteHttpExceptions: true };
  let res = UrlFetchApp.fetch('https://api.brevo.com/v3/transactionalSMS/send', opts);
  if (res.getResponseCode() === 404) res = UrlFetchApp.fetch('https://api.brevo.com/v3/transactionalSMS/sms', opts);
  const code = res.getResponseCode();
  return code >= 200 && code < 300 ? 'ok' : 'erreur ' + code + ' ' + res.getContentText().slice(0, 120);
}

/** SMS aux personnes (adresses du mail) qui ont un téléphone et l'option SMS cochée */
function smsPourAdresses_(toCsv, sujet, lien) {
  const reg = lireReglages_();
  if (reg.smsActif !== 'oui' || !reg.smsCle || reg.modeTest === 'oui') return '';
  const users = all_('Utilisateurs');
  let n = 0, err = 0;
  String(toCsv || '').split(',').forEach(function (adr) {
    const u = users.filter(function (x) { return x.email === adr.trim().toLowerCase() && x.sms === 'oui' && x.telephone; })[0];
    if (!u) return;
    const r = envoyerSms_(u.telephone, (reg.entreprise || NOM_APPLI) + ' : ' + sujet + (lien ? ' ' + lien : ''));
    if (r === 'ok') n++; else err++;
  });
  return n || err ? ' · SMS : ' + n + ' envoyé(s)' + (err ? ', ' + err + ' en erreur' : '') : '';
}

function smsTest_(d, user) {
  const tel = d.telephone || (utilisateur_(user.email) || {}).telephone;
  if (!tel) throw erreur_('Indiquez un numéro de téléphone.');
  const r = envoyerSms_(tel, (lireReglages_().entreprise || NOM_APPLI) + ' : SMS d\'essai depuis l\'appli.');
  if (r !== 'ok') throw erreur_('Le SMS n\'est pas parti : ' + r);
  return r;
}

/* ==================================================================
 * 8 septies. AGENDA : CHANGEMENTS FAITS DANS GOOGLE AGENDA, RECHERCHE
 * ================================================================== */

/** Créneau d'un rendez-vous selon ses heures (matin, après-midi ou journée) */
function creneauEvenement_(ev) {
  if (ev.isAllDayEvent()) return 'journee';
  const reg = lireReglages_();
  const mn = function (k) { const p = String(reg[k] || REGLAGES_DEFAUT[k]).split(':').map(Number); return p[0] * 60 + (p[1] || 0); };
  const deb = ev.getStartTime(), fin = ev.getEndTime();
  const md = deb.getHours() * 60 + deb.getMinutes(), mf = fin.getHours() * 60 + fin.getMinutes();
  const midi = (mn('matinFin') + mn('apremDebut')) / 2;
  if (mf <= midi) return 'matin';
  if (md >= midi) return 'apres_midi';
  return 'journee';
}

/**
 * Remonte dans l'appli les interventions déplacées, raccourcies ou supprimées directement dans l'agenda.
 * Les jours restants sont regroupés en périodes de jours qui se suivent. Renvoie le nombre de chantiers changés.
 */
function synchroAgenda_() {
  const limite = jour_(ajouterJours_(new Date(), -14));
  const cal = agenda_();
  const parDossier = {};
  all_('Interventions').forEach(function (it) {
    if (it.demo === 'oui' || !it.eventId) return;
    const fin = it.dateFin || it.date;
    if (fin < limite) return;
    (parDossier[it.dossierId] = parDossier[it.dossierId] || []).push(it);
  });
  let n = 0;
  Object.keys(parDossier).forEach(function (dossierId) {
    const dos = trouver_('Dossiers', 'id', dossierId);
    if (!dos) return;
    const changements = [];
    parDossier[dossierId].forEach(function (it) {
      const ids = String(it.eventId).split(',').filter(Boolean);
      const prevus = joursPeriode_(it);
      const reels = [];
      let change = false;
      ids.forEach(function (id, i) {
        let ev = null;
        try { ev = cal.getEventById(id); } catch (e) { ev = null; }
        const prevu = prevus[i];
        if (!ev) { change = true; if (prevu) changements.push(formatFr_(prevu.date) + ' supprimé de l\'agenda'); return; }
        const j = { date: jour_(ev.getStartTime()), creneau: creneauEvenement_(ev), id: id };
        if (!prevu || prevu.date !== j.date || prevu.creneau !== j.creneau) {
          change = true;
          changements.push((prevu ? formatFr_(prevu.date) + ' (' + LIB_CRENEAU[prevu.creneau] + ')' : 'Un jour') + ' → ' + formatFr_(j.date) + ' (' + LIB_CRENEAU[j.creneau] + ')');
        }
        reels.push(j);
      });
      if (!change) return;
      // Regroupe les jours qui se suivent en périodes
      reels.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.creneau === 'apres_midi' ? 1 : -1); });
      const groupes = [];
      reels.forEach(function (j) {
        const g = groupes[groupes.length - 1];
        if (g && ecartJours_(g[g.length - 1].date, j.date) === 1) g.push(j); else groupes.push([j]);
      });
      if (!groupes.length) { delete_('Interventions', 'id', it.id); return; }
      groupes.forEach(function (g, k) {
        const ligne = {
          date: g[0].date, creneau: g[0].creneau, dateFin: g[g.length - 1].date,
          creneauFin: g[g.length - 1].creneau, eventId: g.map(function (x) { return x.id; }).join(',')
        };
        if (k === 0) update_('Interventions', 'id', it.id, ligne);
        else {
          ligne.id = nouvelId_('I'); ligne.dossierId = dossierId; ligne.travaux = it.travaux; ligne.techniciens = it.techniciens || ''; ligne.demo = 'non'; ligne.creeLe = horodatage_(new Date());
          insert_('Interventions', ligne);
        }
      });
    });
    if (!changements.length) return;
    n++;
    const its = interventionsDe_(dossierId);
    const debuts = its.map(function (x) { return x.date; }).sort();
    const fins = its.map(function (x) { return x.dateFin || x.date; }).sort();
    majDossier_(dossierId, { dateDebut: debuts[0] || '', dateFin: fins[fins.length - 1] || '' });
    log_(dossierId, { nom: 'Agenda Google' }, 'Planning modifié dans l\'agenda', changements.join(' ; '));
    const vars = varsDossier_(trouver_('Dossiers', 'id', dossierId));
    vars.changement = changements.join('\n');
    envoyerMaintenant_('agenda_modifie', vars, dossierId);
  });
  return n;
}

/** Recherche dans l'agenda avec plusieurs mots (tous doivent être présents, dans n'importe quel ordre) */
function chercherAgenda_(d) {
  const mots = normaliser_(d.mots || '').split(/[\s,;]+/).map(function (s) { return s.trim(); }).filter(Boolean);
  if (!mots.length) throw erreur_('Tapez au moins un mot.');
  const du = d.du ? ajouterJours_(d.du, 0) : ajouterJours_(new Date(), -180);
  const au = d.au ? ajouterJours_(d.au, 1) : ajouterJours_(new Date(), 180);
  if (ecartJours_(du, au) > 800) throw erreur_('Période trop longue (2 ans au maximum).');
  const connus = clesFusionnees_();
  all_('Dossiers').forEach(function (x) { if (x.eventKey) connus[x.eventKey] = x.id; });
  const out = [];
  agenda_().getEvents(du, au).forEach(function (ev) {
    if (out.length >= 150) return;
    const titre = ev.getTitle() || '';
    const texte = normaliser_(titre + ' ' + (ev.getDescription() || '') + ' ' + (ev.getLocation() || ''));
    if (!mots.every(function (m) { return texte.indexOf(m) >= 0; })) return;
    const key = ev.getId() + '|' + ev.getStartTime().toISOString();
    out.push({
      key: key, titre: titre, date: jour_(ev.getStartTime()),
      heure: ev.isAllDayEvent() ? '' : Utilities.formatDate(ev.getStartTime(), tz_(), 'HH:mm'),
      lieu: ev.getLocation() || '', description: String(ev.getDescription() || '').slice(0, 300),
      dossierId: connus[key] || ''
    });
  });
  return out;
}

/** Crée un dossier à partir d'un rendez-vous trouvé par la recherche */
function dossierDepuisAgenda_(d, user) {
  const parts = String(d.key || '').split('|');
  const start = new Date(parts[1]);
  if (!parts[0] || isNaN(start.getTime())) throw erreur_('Rendez-vous introuvable.');
  if (all_('Dossiers').some(function (x) { return x.eventKey === d.key; })) throw erreur_('Ce rendez-vous a déjà un dossier.');
  const ev = agenda_().getEvents(new Date(start.getTime() - 60000), new Date(start.getTime() + 24 * 3600000))
    .filter(function (e) { return e.getId() === parts[0]; })[0];
  if (!ev) throw erreur_('Rendez-vous introuvable dans l\'agenda.');
  const mots = String(lireReglages_().motsCles || 'devis').split(',').map(normaliser_).map(function (s) { return s.trim(); }).filter(Boolean);
  return creerDossierEvenement_(ev, d.key, mots, user);
}


/* ==================================================================
 * 8 octies. TEMPS DU CHANTIER : PRÉVU, PLANIFIÉ, PASSÉ
 * Le temps réel est lu dans l'agenda (rendez-vous 🔨 du chantier) et ne compte
 * que les heures de travail : créneaux matin et après-midi des réglages,
 * hors week-ends, jours fériés et jours non travaillés.
 * ================================================================== */

function minutes_(hhmm) {
  const p = String(hhmm || '').split(':').map(Number);
  return (p[0] || 0) * 60 + (p[1] || 0);
}

/** Créneaux de travail d'une journée, en minutes depuis minuit */
function creneauxTravail_() {
  const reg = lireReglages_();
  const v = function (k) { return minutes_(reg[k] || REGLAGES_DEFAUT[k]); };
  return [[v('matinDebut'), v('matinFin')], [v('apremDebut'), v('apremFin')]];
}

/** Durée d'une journée de travail, en heures (8 h avec les horaires par défaut) */
function heuresJournee_() {
  return creneauxTravail_().reduce(function (t, c) { return t + Math.max(0, c[1] - c[0]); }, 0) / 60;
}

/** Heures d'un lieu dans une journée : journée, matin, après-midi, ou nombre saisi */
function heuresLieu_(temps, heures) {
  const c = creneauxTravail_();
  if (temps === 'heures') return Math.round(Number(String(heures || '').replace(',', '.')) * 100) / 100 || 0;
  if (temps === 'matin') return (c[0][1] - c[0][0]) / 60;
  if (temps === 'apres_midi') return (c[1][1] - c[1][0]) / 60;
  return heuresJournee_();
}

/**
 * Heures déclarées par les techniciens sur un chantier (« Ma journée »).
 * Pour les anciennes déclarations sans temps, la journée est partagée entre les lieux.
 */
function tempsDeclares_(dossierId) {
  const parTech = {};
  let total = 0;
  all_('Pointages').forEach(function (p) {
    if (p.statut !== 'present') return;
    let ls = [];
    try { ls = JSON.parse(p.lieux || '[]'); } catch (e) { ls = []; }
    ls.forEach(function (l) {
      if (l.dossierId !== dossierId) return;
      const h = Number(l.heures) > 0 ? Number(l.heures) : heuresJournee_() / Math.max(1, ls.length);
      const t = parTech[p.email] = parTech[p.email] || { email: p.email, heures: 0, jours: 0, dernier: '' };
      t.heures += h; t.jours++; if (p.date > t.dernier) t.dernier = p.date;
      total += h;
    });
  });
  const liste = Object.keys(parTech).map(function (k) { const t = parTech[k]; t.heures = Math.round(t.heures * 100) / 100; return t; })
    .sort(function (a, b) { return b.heures - a.heures; });
  return { total: Math.round(total * 100) / 100, liste: liste };
}

/** Temps prévu saisi (valeur + unité) → heures */
function tempsPrevuDe_(valeur, unite) {
  const v = Number(String(valeur || '').replace(',', '.'));
  if (!valeur || !(v > 0)) return { tempsValeur: '', tempsUnite: '', tempsPrevu: '' };
  const u = ['jour', 'demi', 'heure'].indexOf(unite) >= 0 ? unite : 'jour';
  const h = u === 'heure' ? v : u === 'demi' ? v * heuresJournee_() / 2 : v * heuresJournee_();
  return { tempsValeur: String(v), tempsUnite: u, tempsPrevu: String(Math.round(h * 100) / 100) };
}

/** « 20 h (2,5 j) » */
function libelleTemps_(h) {
  const j = Math.round(h / heuresJournee_() * 10) / 10;
  return String(Math.round(h * 10) / 10).replace('.', ',') + ' h (' + String(j).replace('.', ',') + ' j)';
}

/** Jours fériés en France pour une année : { 'AAAA-MM-JJ': true } */
function joursFeries_(annee) {
  // Dimanche de Pâques (algorithme de Meeus)
  const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31), jour = ((h + l - 7 * m + 114) % 31) + 1;
  const paques = new Date(annee, mois - 1, jour, 12);
  const decale = function (n) { const x = new Date(paques.getTime()); x.setDate(x.getDate() + n); return jour_(x); };
  const out = {};
  ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'].forEach(function (md) { out[annee + '-' + md] = true; });
  out[decale(1)] = true;   // lundi de Pâques
  out[decale(39)] = true;  // Ascension
  out[decale(50)] = true;  // lundi de Pentecôte
  return out;
}

/** Ce jour (AAAA-MM-JJ) est-il travaillé ? */
function jourTravaille_(iso, cache) {
  const dt = ajouterJours_(iso, 0);
  const js = dt.getDay();
  if ((cache.ouvres || [1, 2, 3, 4]).indexOf(js) < 0) return false;
  const an = Number(iso.slice(0, 4));
  if (!cache.feries[an]) cache.feries[an] = joursFeries_(an);
  if (cache.feries[an][iso]) return false;
  return !cache.fermetures.some(function (p) { return iso >= p[0] && iso <= p[1]; });
}

function cacheJours_() {
  const fermetures = String(lireReglages_().joursNonTravailles || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean)
    .map(function (x) { const p = x.split('/'); return [p[0].trim(), (p[1] || p[0]).trim()]; });
  return { feries: {}, fermetures: fermetures, ouvres: joursOuvres_() };
}
/** Jours travaillés par l'entreprise (0 = dimanche … 6 = samedi), réglable ; par défaut du lundi au jeudi */
function joursOuvres_() {
  const t = String(lireReglages_().joursOuvres || REGLAGES_DEFAUT.joursOuvres);
  const l = t.split(',').map(function (x) { return Number(x.trim()); }).filter(function (n) { return n >= 0 && n <= 6; });
  return l.length ? l : [1, 2, 3, 4];
}

/** Heures de travail effectives entre deux instants */
function heuresEffectives_(debut, fin, cache) {
  if (!(fin > debut)) return 0;
  const creneaux = creneauxTravail_();
  let total = 0;
  for (let j = jour_(debut), n = 0; j <= jour_(fin) && n < 400; j = jour_(ajouterJours_(j, 1)), n++) {
    if (!jourTravaille_(j, cache)) continue;
    const p = j.split('-').map(Number);
    creneaux.forEach(function (c) {
      const cd = new Date(p[0], p[1] - 1, p[2], 0, c[0]), cf = new Date(p[0], p[1] - 1, p[2], 0, c[1]);
      const d = Math.max(cd.getTime(), debut.getTime()), f = Math.min(cf.getTime(), fin.getTime());
      if (f > d) total += (f - d) / 3600000;
    });
  }
  return total;
}

/**
 * Plages de travail du chantier : lues dans l'agenda quand les rendez-vous existent
 * (ils ont pu être déplacés ou allongés à la main), sinon d'après les interventions de l'appli.
 */
function plagesChantier_(dossierId) {
  const reg = lireReglages_();
  const heure = function (iso, hhmm) { const p = iso.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 0, minutes_(hhmm)); };
  const plages = [];
  let cal = null;
  interventionsDe_(dossierId).forEach(function (it) {
    const ids = String(it.eventId || '').split(',').filter(Boolean);
    let lus = 0;
    if (ids.length && it.demo !== 'oui') {
      if (!cal) cal = agenda_();
      ids.forEach(function (id) {
        let ev = null;
        try { ev = cal.getEventById(id); } catch (e) { ev = null; }
        if (!ev) return;
        lus++;
        plages.push([ev.getStartTime(), ev.getEndTime()]);
      });
    }
    if (lus) return;
    joursPeriode_(it).forEach(function (j) {
      const deb = j.creneau === 'apres_midi' ? reg.apremDebut || REGLAGES_DEFAUT.apremDebut : reg.matinDebut || REGLAGES_DEFAUT.matinDebut;
      const fin = j.creneau === 'matin' ? reg.matinFin || REGLAGES_DEFAUT.matinFin : reg.apremFin || REGLAGES_DEFAUT.apremFin;
      plages.push([heure(j.date, deb), heure(j.date, fin)]);
    });
  });
  return plages;
}

/** Calcule et enregistre le temps planifié et le temps passé (à cette heure) d'un chantier */
function majTemps_(dossierId) {
  const maintenant = new Date();
  const cache = cacheJours_();
  let planifie = 0, passe = 0;
  plagesChantier_(dossierId).forEach(function (p) {
    planifie += heuresEffectives_(p[0], p[1], cache);
    if (p[0] < maintenant) passe += heuresEffectives_(p[0], new Date(Math.min(p[1].getTime(), maintenant.getTime())), cache);
  });
  const r = function (x) { return String(Math.round(x * 100) / 100); };
  const decl = tempsDeclares_(dossierId);
  const patch = {
    tempsPlanifie: planifie ? r(planifie) : '', tempsPasse: passe ? r(passe) : '',
    tempsDeclare: decl.total ? r(decl.total) : '', techsDeclares: decl.liste.length ? JSON.stringify(decl.liste) : ''
  };
  const dos = trouver_('Dossiers', 'id', dossierId);
  if (dos && (dos.tempsPlanifie !== patch.tempsPlanifie || dos.tempsPasse !== patch.tempsPasse ||
    dos.tempsDeclare !== patch.tempsDeclare || dos.techsDeclares !== patch.techsDeclares)) {
    patch.tempsMaj = horodatage_(maintenant);
    update_('Dossiers', 'id', dossierId, patch);
  }
  return patch;
}

/** Toutes les heures : chantiers planifiés, en cours ou terminés depuis moins d'un mois */
function majTempsChantiers_() {
  const limite = jour_(ajouterJours_(new Date(), -31));
  all_('Dossiers').forEach(function (d) {
    if (['planifie', 'en_cours', 'termine', 'materiel', 'commande'].indexOf(d.etape) < 0 || !d.dateDebut) return;
    if (d.etape === 'termine' && (d.dateFinChantier || d.dateFin || '') < limite) return;
    majTemps_(d.id);
  });
}


/* ==================================================================
 * 8 nonies. MESSAGES NON LUS ET AVERTISSEMENT DE L'ÉQUIPE
 * ================================================================== */

/**
 * Note que cette personne a lu la discussion du chantier.
 * Renvoie la date de la lecture précédente (pour montrer les nouveaux messages).
 */
function marquerLu_(email, dossierId) {
  const l = all_('Lectures').filter(function (x) { return x.email === email && x.dossierId === dossierId; })[0];
  const maintenant = horodatageSec_(new Date());
  if (!l) {
    insert_('Lectures', { email: email, dossierId: dossierId, vuLe: maintenant });
    // Première ouverture : les messages des 7 derniers jours comptent comme nouveaux (comme la pastille)
    return horodatageSec_(ajouterJours_(new Date(), -7));
  }
  // On n'écrit que s'il y a eu un message depuis la dernière lecture (la discussion se relit toutes les 30 s)
  const recent = all_('Commentaires').some(function (c) { return c.dossierId === dossierId && c.date > l.vuLe; });
  if (recent) {
    const sh = sheet_('Lectures');
    const vals = sh.getDataRange().getDisplayValues();
    for (let r = 1; r < vals.length; r++) {
      if (vals[r][0] === email && vals[r][1] === dossierId) { sh.getRange(r + 1, 3).setValue(maintenant); break; }
    }
    CACHE_ = {};
  }
  return l.vuLe;
}

/** Nombre de messages non lus par chantier (messages des autres, depuis la dernière lecture ; 7 jours au plus si jamais ouvert) */
function nonLus_(user, ids) {
  const vus = {};
  all_('Lectures').forEach(function (l) { if (l.email === user.email) vus[l.dossierId] = l.vuLe; });
  const limite = horodatageSec_(ajouterJours_(new Date(), -7));
  const out = {};
  all_('Commentaires').forEach(function (c) {
    // Seuls les messages d'exemple créés par la démo sont écartés (pas ceux écrits pendant les essais)
    if (!ids[c.dossierId] || c.auteurEmail === user.email || String(c.id).indexOf('DEMO') === 0) return;
    if (c.date > (vus[c.dossierId] || limite)) out[c.dossierId] = (out[c.dossierId] || 0) + 1;
  });
  return out;
}

/** Dernier message non lu de chaque chantier (pour le tableau de bord) */
function derniersNonLus_(user, ids) {
  const vus = {};
  all_('Lectures').forEach(function (l) { if (l.email === user.email) vus[l.dossierId] = l.vuLe; });
  const limite = horodatageSec_(ajouterJours_(new Date(), -7));
  const out = {};
  all_('Commentaires').forEach(function (c) {
    // Seuls les messages d'exemple créés par la démo sont écartés (pas ceux écrits pendant les essais)
    if (!ids[c.dossierId] || c.auteurEmail === user.email || String(c.id).indexOf('DEMO') === 0) return;
    if (c.date <= (vus[c.dossierId] || limite)) return;
    if (!out[c.dossierId] || c.date >= out[c.dossierId].date) {
      out[c.dossierId] = { date: c.date, auteur: c.auteur, texte: String(c.texte || '').slice(0, 140), photo: c.photo ? 'oui' : '', fichier: c.nomFichier || '' };
    }
  });
  return out;
}

/**
 * Mail (et SMS si coché) à l'équipe du chantier quand un message est déposé :
 * administrateurs actifs, techniciens affectés et personnes ayant déjà écrit dans la discussion
 * (si « envoyer aussi aux techniciens » est coché), plus les adresses ajoutées dans le réglage.
 * L'auteur n'est pas prévenu. Pour ne pas inonder les boîtes, une personne reçoit au plus
 * un mail par chantier toutes les 15 minutes ; la pastille de l'appli montre le reste.
 */
function notifierMessage_(dos, user, message) {
  const m = configMail_('nouveau_message');
  if (!m || m.active !== 'oui') return;
  const liste = [];
  all_('Utilisateurs').forEach(function (u) { if (u.role === 'admin' && u.actif !== 'non') liste.push(u.email); });
  if (m.copieTechniciens === 'oui') {
    String(dos.techniciens || '').split(',').forEach(function (e) { liste.push(e); });
    all_('Commentaires').forEach(function (c) { if (c.dossierId === dos.id && c.auteurEmail) liste.push(c.auteurEmail); });
  }
  String(m.destinataires || '').split(',').forEach(function (e) { liste.push(e); });
  const actifs = {};
  all_('Utilisateurs').forEach(function (u) { actifs[u.email] = u.actif !== 'non'; });
  const cache = CacheService.getScriptCache();
  const vus = {};
  const to = liste.map(function (x) { return String(x || '').trim().toLowerCase(); }).filter(function (x) {
    if (!x || vus[x] || x === user.email || actifs[x] === false) return false;
    vus[x] = true;
    const cle = 'msg|' + dos.id + '|' + x;
    if (cache.get(cle)) return false;
    cache.put(cle, '1', 900);
    return true;
  });
  if (!to.length) return;
  const vars = varsDossier_(dos);
  vars.auteur = user.nom || user.email;
  vars.message = String(message || '').slice(0, 1500);
  const copie = JSON.parse(JSON.stringify(m));
  copie.destinataires = to.join(',');
  copie.copieTechniciens = 'non';
  envoyer_(copie, vars);
}


/* ==================================================================
 * 8 decies. NOTIFICATIONS SUR LES TÉLÉPHONES (Firebase Cloud Messaging)
 * Chaque mail envoyé par l'appli part aussi en notification sur les téléphones
 * (et ordinateurs) que le destinataire a activés. La clé du « compte de service »
 * Firebase est rangée dans les propriétés du programme, jamais dans le tableur.
 * ================================================================== */

/** Compte de service Firebase (JSON) ou null */
function compteFirebase_() {
  const brut = PropertiesService.getScriptProperties().getProperty('FCM_COMPTE');
  if (!brut) return null;
  try {
    const c = JSON.parse(brut);
    return c.client_email && c.private_key && c.project_id ? c : null;
  } catch (e) { return null; }
}

/** Réglages : coller le contenu du fichier JSON du compte de service (vide = retirer) */
function enregistrerCleFirebase_(d) {
  const props = PropertiesService.getScriptProperties();
  const texte = String(d.json || '').trim();
  if (!texte) { props.deleteProperty('FCM_COMPTE'); return 'retiré'; }
  let c;
  try { c = JSON.parse(texte); } catch (e) { throw erreur_('Ce n\'est pas le contenu du fichier JSON (il doit commencer par { et finir par }).'); }
  if (!c.client_email || !c.private_key || !c.project_id || c.type !== 'service_account') {
    throw erreur_('Ce fichier n\'est pas une clé de compte de service Firebase (Paramètres du projet > Comptes de service > Générer une nouvelle clé privée).');
  }
  props.setProperty('FCM_COMPTE', JSON.stringify({ client_email: c.client_email, private_key: c.private_key, project_id: c.project_id }));
  CacheService.getScriptCache().remove('fcm_jeton');
  // Vérification immédiate : on demande un jeton d'accès à Google
  jetonFcm_();
  return c.project_id;
}

/** Jeton d'accès à Firebase Cloud Messaging (gardé 50 minutes) */
function jetonFcm_() {
  const cache = CacheService.getScriptCache();
  const deja = cache.get('fcm_jeton');
  if (deja) return deja;
  const c = compteFirebase_();
  if (!c) throw erreur_('Notifications non réglées : la clé Firebase manque.');
  const b64 = function (o) { return Utilities.base64EncodeWebSafe(typeof o === 'string' ? o : JSON.stringify(o)).replace(/=+$/, ''); };
  const maintenant = Math.floor(Date.now() / 1000);
  const entete = b64({ alg: 'RS256', typ: 'JWT' });
  const corps = b64({
    iss: c.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: maintenant, exp: maintenant + 3600
  });
  const signature = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(entete + '.' + corps, c.private_key)).replace(/=+$/, '');
  const rep = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: entete + '.' + corps + '.' + signature }
  });
  const r = JSON.parse(rep.getContentText() || '{}');
  if (!r.access_token) throw erreur_('Google refuse la clé Firebase : ' + (r.error_description || r.error || rep.getResponseCode()));
  cache.put('fcm_jeton', r.access_token, 3000);
  return r.access_token;
}

/** Un téléphone (ou ordinateur) active les notifications : on garde son jeton */
function enregistrerAppareil_(d, user) {
  const jeton = String(d.jeton || '').trim();
  if (jeton.length < 20) throw erreur_('Jeton de notification invalide.');
  const appareil = String(d.appareil || 'Appareil').slice(0, 60);
  const existant = all_('Appareils').filter(function (a) { return a.jeton === jeton; })[0];
  if (existant) {
    update_('Appareils', 'id', existant.id, { email: user.email, appareil: appareil, vuLe: horodatage_(new Date()) });
    return existant.id;
  }
  const id = nouvelId_('N');
  insert_('Appareils', { id: id, email: user.email, jeton: jeton, appareil: appareil, creeLe: horodatage_(new Date()), vuLe: horodatage_(new Date()) });
  return id;
}

/** Arrêter les notifications sur un appareil (le sien ; l'administrateur peut retirer n'importe lequel) */
function supprimerAppareil_(d, user) {
  all_('Appareils').filter(function (a) {
    return (a.jeton === d.jeton || a.id === d.id) && (a.email === user.email || estAdmin_(user));
  }).forEach(function (a) { delete_('Appareils', 'id', a.id); });
}

/** Texte court de la notification : le mail sans la formule de politesse, sur une ou deux lignes */
function texteNotification_(corps) {
  return String(corps || '').split('\n').map(function (l) { return l.trim(); })
    .filter(function (l) { return l && !/^bonjour\b/i.test(l); }).join(' ').replace(/\s+/g, ' ').slice(0, 180);
}

/**
 * Envoie une notification à tous les appareils de ces adresses.
 * Renvoie un petit compte rendu pour le journal (« · notif : 2 »).
 */
function pushPourAdresses_(toCsv, titre, corps, lien) {
  if (!compteFirebase_()) return '';
  let emails = String(toCsv || '').split(',').map(function (e) { return e.trim().toLowerCase(); }).filter(Boolean);
  // Horaires d'accès : pas de notification à quelqu'un dont l'appli est fermée (réglable)
  if (lireReglages_().accesCoupeNotifs !== 'non') {
    const maintenant = new Date();
    emails = emails.filter(function (e) { return !accesFerme_(utilisateur_(e), maintenant); });
  }
  const appareils = all_('Appareils').filter(function (a) { return emails.indexOf(a.email) >= 0; });
  if (!appareils.length) return '';
  let jeton;
  try { jeton = jetonFcm_(); } catch (e) { Logger.log('Notifications : ' + e); return ' · notif : erreur de clé'; }
  const projet = compteFirebase_().project_id;
  const url = lien || CONFIG.APP_URL;
  let ok = 0, ko = 0;
  appareils.forEach(function (a) {
    const message = {
      message: {
        token: a.jeton,
        notification: { title: String(titre || NOM_APPLI).slice(0, 120), body: texteNotification_(corps) },
        data: { url: url },
        webpush: {
          headers: { Urgency: 'high', TTL: '86400' },
          notification: { icon: CONFIG.APP_URL + '/icon-192.png', badge: CONFIG.APP_URL + '/icon-192.png', tag: url, renotify: true },
          fcm_options: { link: url }
        }
      }
    };
    try {
      const rep = UrlFetchApp.fetch('https://fcm.googleapis.com/v1/projects/' + projet + '/messages:send', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + jeton }, payload: JSON.stringify(message)
      });
      const code = rep.getResponseCode();
      if (code >= 200 && code < 300) { ok++; return; }
      ko++;
      // Appareil qui n'existe plus (appli désinstallée, notifications coupées) : on l'oublie
      if (code === 404 || /UNREGISTERED|registration-token-not-registered|not a valid FCM registration token/i.test(rep.getContentText())) {
        delete_('Appareils', 'id', a.id);
      } else {
        Logger.log('Notification ' + code + ' : ' + rep.getContentText().slice(0, 200));
      }
    } catch (e) { ko++; Logger.log('Notification : ' + e); }
  });
  return ' · notif : ' + ok + (ko ? ' (' + ko + ' en échec)' : '');
}

/** Bouton « M'envoyer une notification d'essai » */
function pushTest_(user) {
  if (!compteFirebase_()) throw erreur_('Les notifications ne sont pas encore réglées par l\'administrateur (clé Firebase).');
  if (!all_('Appareils').some(function (a) { return a.email === user.email; })) throw erreur_('Activez d\'abord les notifications sur cet appareil.');
  const r = pushPourAdresses_(user.email, NOM_APPLI + ' : essai', 'Bonjour,\nLes notifications fonctionnent sur cet appareil. 👍', CONFIG.APP_URL);
  if (!/notif : [1-9]/.test(r)) throw erreur_('La notification n\'est pas partie' + r.replace(' · notif :', ' :') + '. Réactivez les notifications sur cet appareil.');
  return r;
}

/* ==================================================================
 * 9. DONNÉES DE DÉMONSTRATION
 * ================================================================== */

function chargerDemo_() {
  supprimerDemo_();
  const t = jour_(new Date());
  const j = function (n) { return jour_(ajouterJours_(t, n)); };
  const now = horodatage_(new Date());
  const techs = all_('Utilisateurs').filter(function (u) { return u.role === 'technicien' && u.actif !== 'non'; }).map(function (u) { return u.email; });
  const tech1 = techs[0] || '', tech2 = techs[1] || techs[0] || '';
  const base = function (o) {
    const d = { avancement: '0', demo: 'oui', creeLe: now, majLe: now, eventKey: '' };
    Object.keys(o).forEach(function (k) { d[k] = o[k]; });
    if (d.lat && d.lng) {
      const km = distanceDepart_(Number(d.lat), Number(d.lng));
      if (km !== null) { d.distanceKm = String(km); d.zone = zonePour_(km); }
    }
    return d;
  };
  const dossiers = [
    base({ id: 'DEMO1', dateRdv: j(-5), heureRdv: '10:00', titreRdv: 'Devis Martin – rénovation tableau', lieu: '12 rue des Écoles, Pouillon', lat: '43.6047', lng: '-1.0058', client: 'M. et Mme Martin', etape: 'devis_a_faire' }),
    base({ id: 'DEMO2', dateRdv: j(-1), heureRdv: '14:30', titreRdv: 'Devis Durand – climatisation', lieu: 'Narrosse', lat: '43.7033', lng: '-1.0011', client: 'Durand', etape: 'devis_a_faire' }),
    base({ id: 'DEMO3', dateRdv: j(-25), titreRdv: 'Devis Lefebvre – maison neuve', lieu: 'Saint-Paul-lès-Dax', lat: '43.7254', lng: '-1.0517', client: 'Lefebvre', etape: 'devis_envoye', numDevis: 'D-2026-101', dateDevis: j(-17), prochaineRelance: j(-2) }),
    base({ id: 'DEMO4', dateRdv: j(-12), titreRdv: 'Devis Garcia – bornes de recharge', lieu: 'Orist', lat: '43.6339', lng: '-1.1689', client: 'Garcia', etape: 'devis_envoye', numDevis: 'D-2026-108', dateDevis: j(-6), prochaineRelance: j(9) }),
    base({ id: 'DEMO5', dateRdv: j(-30), titreRdv: 'Devis Bernard – mise aux normes', lieu: 'Cagnotte', lat: '43.6081', lng: '-1.0731', client: 'Bernard', etape: 'commande', numDevis: 'D-2026-095', dateDevis: j(-24), numCommande: 'CMD-5521', dateValidation: j(-4) }),
    base({ id: 'DEMO6', tempsValeur: '3', tempsUnite: 'demi', tempsPrevu: '12', dateRdv: j(-40), titreRdv: 'Devis Petit – pompe à chaleur', lieu: 'Peyrehorade', lat: '43.5462', lng: '-1.1050', client: 'Petit', etape: 'planifie', numDevis: 'D-2026-088', dateDevis: j(-35), numCommande: 'CMD-5498', dateValidation: j(-15), chantier: 'PAC Petit', dateDebut: j(2), dateFin: j(3), techniciens: tech1 }),
    base({ id: 'DEMO7', tempsValeur: '5', tempsUnite: 'jour', tempsPrevu: '40', dateRdv: j(-50), titreRdv: 'Devis Roux – rénovation complète', lieu: '8 avenue Saint-Vincent-de-Paul, Dax', lat: '43.7102', lng: '-1.0536', client: 'Roux', etape: 'en_cours', numDevis: 'D-2026-070', dateDevis: j(-45), numCommande: 'CMD-5460', dateValidation: j(-30), chantier: 'Rénovation Roux', dateDebut: j(-2), dateFin: j(3), avancement: '40', techniciens: [tech1, tech2].filter(Boolean).join(',') }),
    base({ id: 'DEMO8', tempsValeur: '30', tempsUnite: 'heure', tempsPrevu: '30', dateRdv: j(-60), titreRdv: 'Devis Moreau – éclairage extérieur', lieu: 'Habas', lat: '43.5717', lng: '-0.9283', client: 'Moreau', etape: 'termine', numDevis: 'D-2026-061', dateDevis: j(-55), numCommande: 'CMD-5432', dateValidation: j(-40), chantier: 'Éclairage Moreau', dateDebut: j(-8), dateFin: j(-3), avancement: '100', dateFinChantier: j(-3), pvStatut: 'sans_reserves', pvDate: j(-3), techniciens: tech2 }),
    base({ id: 'DEMO9', dateRdv: j(-45), titreRdv: 'Devis Fournier – domotique', lieu: 'Saint-Geours-de-Maremne', lat: '43.6889', lng: '-1.2275', client: 'Fournier', etape: 'refuse', numDevis: 'D-2026-077', dateDevis: j(-40), motifRefus: 'Prix', dateCloture: j(-10) })
  ];
  dossiers.forEach(function (d) { insert_('Dossiers', d); });
  [
    { id: 'DEMOC1', dossierId: 'DEMO6', statut: 'commandee', fournisseur: 'Rexel Dax', dateCommande: j(-10), dateLivraison: j(1) },
    { id: 'DEMOC2', dossierId: 'DEMO7', statut: 'commandee', fournisseur: 'Sonepar', dateCommande: j(-25), dateLivraison: j(-5),
      receptionStatut: 'conforme', dateReception: j(-5), receptionPar: 'Technicien', numBL: 'BL-8812' },
    { id: 'DEMOC3', dossierId: 'DEMO7', statut: 'demandee', demande: '2 disjoncteurs 16 A\n1 interrupteur différentiel 40 A 30 mA\n25 m de câble R2V 3G2,5',
      demandePar: 'Technicien', dateDemande: j(-1) }
  ].forEach(function (c) {
    c.commentaire = ''; c.demo = 'oui'; c.creeLe = now;
    insert_('Commandes', c);
  });
  insert_('Factures', { id: 'DEMOF1', dossierId: 'DEMO8', type: 'finale', pourcentage: '100', commentaire: '', dateDemande: j(-3), demandePar: 'Technicien', faite: 'non', dateFaite: '', demo: 'oui' });
  insert_('Factures', { id: 'DEMOF2', dossierId: 'DEMO7', type: 'intermediaire', pourcentage: '30', commentaire: 'Saignées et passage des gaines terminés', dateDemande: j(-1), demandePar: 'Technicien', faite: 'non', dateFaite: '', demo: 'oui' });
  insert_('Commentaires', { id: 'DEMOM1', dossierId: 'DEMO7', date: j(-1) + ' 17:40', auteur: 'Technicien', auteurEmail: tech1, texte: 'Gaines passées au rez-de-chaussée. Demain : étage et tableau.', photo: '', demo: 'oui' });
  insert_('Commentaires', { id: 'DEMOM2', dossierId: 'DEMO7', date: j(-1) + ' 18:05', auteur: 'Administration', auteurEmail: '', texte: 'Merci. Le client passe demain vers 10 h pour valider l\'emplacement des prises de la cuisine.', photo: '', demo: 'oui' });
  // Présences et congés d'exemple pour le premier technicien
  if (tech1) {
    [-3, -2, -1].forEach(function (n) {
      const dos = n === -3 ? dossiers[7] : dossiers[6];
      insert_('Pointages', {
        id: 'DEMOP' + (-n), date: j(n), email: tech1, statut: 'present', motif: '',
        lieux: JSON.stringify([{ dossierId: dos.id, libelle: dos.chantier, lat: dos.lat, lng: dos.lng, km: dos.distanceKm, temps: 'journee', heures: '8' }]),
        distanceKm: dos.distanceKm, zone: dos.zone, commentaire: '', saisiPar: 'Démo', majLe: now, demo: 'oui'
      });
    });
    insert_('Conges', { id: 'DEMOCG1', email: tech1, motif: 'Congés payés', dateDebut: j(20), creneauDebut: 'journee', dateFin: j(24), creneauFin: 'journee',
      commentaire: 'Vacances de Noël', statut: 'demande', dateDemande: j(-1), demo: 'oui' });
  }
  if (tech2 && tech2 !== tech1) {
    const d7 = dossiers[6];
    insert_('Pointages', {
      id: 'DEMOP9', date: j(-1), email: tech2, statut: 'present', motif: '',
      lieux: JSON.stringify([{ dossierId: d7.id, libelle: d7.chantier, lat: d7.lat, lng: d7.lng, km: d7.distanceKm, temps: 'matin', heures: '4' }]),
      distanceKm: d7.distanceKm, zone: d7.zone, commentaire: '', saisiPar: 'Démo', majLe: now, demo: 'oui'
    });
  }
  if (tech2) {
    insert_('Conges', { id: 'DEMOCG2', email: tech2, motif: 'Absence école', dateDebut: j(7), creneauDebut: 'journee', dateFin: j(8), creneauFin: 'journee',
      commentaire: 'Semaine CFA', statut: 'accepte', dateDemande: j(-6), decidePar: 'Démo', dateDecision: j(-5), demo: 'oui' });
  }
  // Interventions d'exemple, pour voir le temps planifié et passé
  [['DEMO7', j(-2), j(0), tech1, 'Saignées et passage des gaines'], ['DEMO7', j(1), j(3), [tech1, tech2].filter(Boolean).join(','), 'Tableau et appareillage'],
    ['DEMO6', j(2), j(3), tech1, ''], ['DEMO8', j(-8), j(-3), tech2, '']].forEach(function (x, i) {
    insert_('Interventions', { id: 'DEMOI' + i, dossierId: x[0], date: x[1], creneau: 'journee', dateFin: x[2], creneauFin: 'journee',
      travaux: x[4], techniciens: x[3], eventId: '', demo: 'oui', creeLe: now });
  });
  dossiers.forEach(function (d) { try { majTemps_(d.id); } catch (e) { Logger.log(e); } });
  dossiers.forEach(function (d) { log_(d.id, { nom: 'Démo' }, 'Dossier de démonstration', ''); });
}

function supprimerDemo_() {
  ['Dossiers', 'Commandes', 'Factures', 'Commentaires', 'Documents', 'Interventions', 'Pointages', 'Conges', 'TravauxSupp', 'ResteAFaire'].forEach(function (name) {
    const sh = sheet_(name);
    const vals = sh.getDataRange().getDisplayValues();
    const col = SCHEMA[name].indexOf('demo');
    for (let r = vals.length - 1; r >= 1; r--) {
      if (vals[r][col] === 'oui') sh.deleteRow(r + 1);
    }
  });
  const sh = sheet_('Historique');
  const vals = sh.getDataRange().getDisplayValues();
  for (let r = vals.length - 1; r >= 1; r--) {
    if (String(vals[r][1]).indexOf('DEMO') === 0) sh.deleteRow(r + 1);
  }
  CACHE_ = {};
}

/* ==================================================================
 * 10. OUTILS : FEUILLES, DATES, IDENTIFIANTS
 * ================================================================== */

let CACHE_ = {};

function sheet_(name) {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw erreur_('Le programme n\'est pas installé : lancez la fonction « installer » dans l\'éditeur.');
  return SpreadsheetApp.openById(id).getSheetByName(name);
}

function lireTable_(name) {
  if (CACHE_[name]) return CACHE_[name];
  const sh = sheet_(name);
  const headers = SCHEMA[name];
  const last = sh.getLastRow();
  const rows = [];
  if (last > 1) {
    const vals = sh.getRange(2, 1, last - 1, headers.length).getDisplayValues();
    vals.forEach(function (v, i) {
      if (v.join('') === '') return;
      const o = { _row: i + 2 };
      headers.forEach(function (h, j) { o[h] = v[j]; });
      rows.push(o);
    });
  }
  CACHE_[name] = rows;
  return rows;
}

function all_(name) {
  return lireTable_(name).map(function (r) {
    const o = {};
    SCHEMA[name].forEach(function (h) { o[h] = r[h]; });
    return o;
  });
}

function trouver_(name, champ, valeur) {
  const r = lireTable_(name).filter(function (x) { return x[champ] === String(valeur); })[0];
  if (!r) return null;
  const o = {};
  SCHEMA[name].forEach(function (h) { o[h] = r[h]; });
  return o;
}

function insert_(name, obj) {
  const sh = sheet_(name);
  const row = SCHEMA[name].map(function (h) { return obj[h] === undefined || obj[h] === null ? '' : String(obj[h]); });
  sh.appendRow(row);
  delete CACHE_[name];
}

function update_(name, champ, valeur, patch) {
  const r = lireTable_(name).filter(function (x) { return x[champ] === String(valeur); })[0];
  if (!r) throw erreur_('Ligne introuvable (' + name + ').');
  const headers = SCHEMA[name];
  const row = headers.map(function (h) { return patch[h] !== undefined ? String(patch[h]) : r[h]; });
  sheet_(name).getRange(r._row, 1, 1, headers.length).setValues([row]);
  delete CACHE_[name];
}

/** Supprime d'un coup toutes les lignes d'une feuille qui répondent au test (du bas vers le haut) */
function supprimerLignes_(name, test) {
  const lignes = lireTable_(name).filter(test).map(function (x) { return x._row; }).sort(function (a, b) { return b - a; });
  if (!lignes.length) return;
  const sh = sheet_(name);
  lignes.forEach(function (r) { sh.deleteRow(r); });
  delete CACHE_[name];
}

function delete_(name, champ, valeur) {
  const r = lireTable_(name).filter(function (x) { return x[champ] === String(valeur); })[0];
  if (!r) return;
  sheet_(name).deleteRow(r._row);
  delete CACHE_[name];
}

function log_(dossierId, user, action, note) {
  insert_('Historique', {
    date: horodatage_(new Date()), dossierId: dossierId, qui: (user && (user.nom || user.email)) || '',
    action: action, note: note || ''
  });
}

function tz_() {
  return Session.getScriptTimeZone() || 'Europe/Paris';
}

/** Date au format AAAA-MM-JJ */
function jour_(d) {
  if (typeof d === 'string') return d.slice(0, 10);
  return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
}

function horodatageSec_(d) {
  return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd HH:mm:ss');
}

function horodatage_(d) {
  return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd HH:mm');
}

/** Ajoute n jours à une date (objet Date ou texte AAAA-MM-JJ) ; renvoie un objet Date à midi */
function ajouterJours_(d, n) {
  const s = jour_(d);
  const p = s.split('-').map(Number);
  const out = new Date(p[0], p[1] - 1, p[2], 12, 0, 0);
  out.setDate(out.getDate() + Number(n || 0));
  return out;
}

function ecartJours_(a, b) {
  return Math.round((ajouterJours_(b, 0).getTime() - ajouterJours_(a, 0).getTime()) / 86400000);
}

/** « aujourd'hui », « demain », « dans 3 jours » */
function quand_(today, date) {
  const n = ecartJours_(today, date);
  if (n <= 0) return 'aujourd\'hui';
  if (n === 1) return 'demain';
  return 'dans ' + n + ' jours';
}

function formatFr_(s) {
  if (!s) return '';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(s);
}

function nouvelId_(prefixe) {
  return prefixe + Utilities.formatDate(new Date(), tz_(), 'yyMMddHHmmss') + Math.floor(Math.random() * 900 + 100);
}
