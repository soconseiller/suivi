# Elec Habitat – ce qui change par rapport à Kalisud

## Version n°28 (11 décembre 2026) : l'IA a accès à tout
- L'assistant IA (et Claude, ChatGPT ou Gemini branchés sur l'appli) lit toutes les données (dossiers, commandes, factures, messages, documents, planning, journées, absences, équipe, réglages, modèles de mails, SAV…) et fait toutes les actions de l'appli : créer et modifier des dossiers, changer d'étape, réponse du client, planifier, commandes et matériel, SAV, reste à faire, factures, journées et absences de l'équipe, utilisateurs, réglages, mails automatiques, envoi d'un mail.
- Les changements se font tout de suite ; l'assistant affiche ce qu'il a fait (✔). Seules les suppressions attendent le clic « Valider » de l'administrateur (et ne se font pas depuis Claude, ChatGPT ou Gemini).
- Jamais : les clés (IA, Kraaft, Firebase, SMS) ni les liens de branchement.

## Version n°26 (10 décembre 2026) : reprises de CSD et de Kalisud
- **SAV** (menu « SAV ») : signalement à la voix ou au clavier, photos et messages vocaux, urgence (Urgent, Gênant, Détail), heures et matériel, « à facturer » / « facturé », suppression. Un lien par chantier permet au client de signaler lui-même un problème (page « Signaler un problème »). Les administrateurs sont prévenus tout de suite.
- **Assistant IA** (menu « Assistant ») pour les administrateurs : Claude, ChatGPT ou Gemini au choix, à l'écrit ou à la voix. Il lit les dossiers, rédige, et propose des changements que l'on valide d'un clic.
- **Branchement aux IA** : un lien secret par administrateur, à coller dans Claude, ChatGPT ou Gemini, pour piloter l'appli depuis ces IA.
- **Travaux supplémentaires** demandés sur le chantier, avec le nom et la signature du client, acceptés ou refusés par l'administrateur.
- **PV de réception signé sur place** (modèle PROFEEL), coordonnées de l'entreprise à remplir dans Réglages.
- **Reste à faire** par chantier, et avancement proposé d'après les heures passées.
- **Chantiers par tranches** : une fiche par tranche à la validation du devis, ou plus tard (« Découper en tranches »).
- **Bouton « Utiliser ma position »** pour remplir l'adresse d'un nouveau dossier, d'un chantier ou d'un SAV.
- **Matériel** : une ligne par article avec son fournisseur (une demande par fournisseur) ; commandes en trois états (à commander, commandée, reçue), plusieurs à la fois.
- **Discussion** : messages les plus récents en haut, photo prise avec l'appareil ou choisie dans la galerie ; historique replié dans la fiche.
- **Page « Devis signés »** : liste par période, recherche et taux d'acceptation.
- **Thème clair ou sombre** au choix, en bas du menu.

## Retiré
- L'étape ARC (contrôle, PDF, mail, compteur).

## Ajouté
- **Couleurs et logo Elec Habitat** (bleu nuit #222468, orange #FF741B), dans l'appli et dans les mails.
- **Deux rôles.** Administrateur : accès à tout. Technicien : voit les chantiers (sans pouvoir en créer), écrit dans la discussion, dépose ses photos et documents, demande du matériel, réceptionne, fait le PV, et gère ses propres présences, trajets et absences.
- **Adresse mail, téléphone et option SMS** pour chaque utilisateur (Réglages > Utilisateurs).
- **Recherche à plusieurs mots** : dans le tableau de bord, les archives, et une page « Chercher dans l'agenda » (tous les mots doivent être présents, dans n'importe quel ordre). Depuis un rendez-vous trouvé, on peut créer un dossier.
- **Documents rangés par type** : Plans, Devis, Photos, Fiches techniques, Schémas, Factures, PV, Réserves, Divers. La liste est modifiable. Dans les réglages (administrateur seulement), un tableau « Accès aux dossiers de documents » permet de cocher, technicien par technicien, les dossiers qu'il peut ouvrir et où il peut déposer. Un technicien sans case cochée ne voit aucun document. Une ligne « Par défaut » s'applique aux nouveaux techniciens (devis et factures décochés).
- **Discussion par chantier** : messages, photos et documents, visibles par toute l'équipe, mise à jour toutes les 30 secondes.
- **Localisation du chantier** : adresse saisie à la main, ou position du téléphone sur place. L'appli affiche la distance, la zone, et des liens Google Maps et Waze.
- **Bouton « Matériel à commander »** : la liste part par mail à l'administrateur et reste dans le chantier. On y indique ensuite la commande (fournisseur, livraison) puis la réception.
- **Ma journée** : présent ou absent, et sur quel(s) chantier(s). Distance à vol d’oiseau depuis le centre d’Heugas (point de départ réglable) et zone (1A : 0-5 km, 1B : 5-10, 2 : 10-20, 3 : 20-30, 4 : 30-40, 5 : 40-50, puis grand déplacement ; zones réglables). Si le technicien passe sur plusieurs lieux, la zone retenue est celle du plus éloigné.
- **Relevé des trajets en PDF**, à tout moment : un technicien ou toute l'équipe, sur la période choisie. Une copie est rangée dans Drive.
- **Rappel quotidien à 15 h, du lundi au vendredi** (réglable), envoyé à chaque technicien qui n'a pas rempli sa journée. Pas d'envoi s'il est en congé.
- **Congés et absences** : demande par le technicien (avec la phrase CI BTP), puis validation ou refus par l'administrateur, avec un mail de réponse. Les absences validées sont inscrites dans l'agenda. Motif « Absence école » inclus. L'administrateur peut aussi saisir directement une absence (par exemple un calendrier d'alternance).
- **Équipe et présences** : tableau de la semaine par technicien. On peut remplir une journée à la place d'un technicien.
- **Mail d'avancement des chantiers** vers l'administrateur (par défaut le vendredi à 17 h, réglable).
- **SMS en plus du mail** (facultatif, compte Brevo, quelques centimes par SMS), à cocher mail par mail. **Boutons WhatsApp** (gratuits, envoi à la main) dans la fiche chantier, l'équipe et les absences.
- **Agenda dans les deux sens** : planifier dans l'appli écrit dans l'agenda, avec le prénom des techniciens. Si une intervention est déplacée ou supprimée dans Google Agenda, l'appli se met à jour dans l'heure et prévient l'administrateur.

- **Temps du chantier** : le temps prévu (en jours, demi-journées ou heures) se saisit à la validation du devis. L'appli calcule le temps planifié et le temps passé d'après l'agenda, en ne comptant que les heures de travail (hors week-ends, jours fériés et jours non travaillés réglables). Elle additionne aussi les heures déclarées par chaque technicien dans « Ma journée » : nombre de personnes sur le chantier, heures par personne, présents du jour.

- **Nouveaux messages** : pastille du nombre de messages non lus (menu, cartes des chantiers, tableau de bord), repère « Nouveaux messages » dans la discussion, et mail (+ SMS si coché) aux administrateurs et à l'équipe du chantier, au plus un mail toutes les 15 minutes par chantier et par personne.

- **Appli sur le téléphone** : installation sur l'écran d'accueil (iPhone et Android), écran « pas de réseau », et **notifications** sur les téléphones pour chaque mail envoyé par l'appli (réglage Firebase : voir GUIDE-NOTIFICATIONS.md).

- **Parties de l'appli activables** (Réglages > « Parties de l'appli ») : commande de matériel, PV de réception, discussion, documents, présences et trajets, congés et absences. Une partie décochée disparaît des menus, des fiches et des écrans techniciens, et ses mails ne partent plus ; rien n'est effacé. Sans la commande de matériel, un devis validé part directement dans « À planifier ».

## Plus tard
- Reprise des chantiers existants depuis Kraft (il faudra un export Excel ou CSV).

## Installation (même principe que Kalisud)
1. Sur le compte Google de l'entreprise, créer un projet Apps Script. Y coller `apps-script/Code.gs` et `appsscript.json`.
2. Remplir `CONFIG.CLIENT_ID` et `CONFIG.APP_URL` dans Code.gs, et `web/config.js`.
3. Lancer une fois la fonction `installer`, puis déployer en « Application Web ».
4. Mettre `web/` sur GitHub puis sur Vercel.
5. Dans Réglages : vérifier le point de départ, ajouter les 5 techniciens, et laisser le mode test tant que les essais ne sont pas finis.
