'use strict';

// Banques de questions et de mots pour les jeux (quiz, énigmes, wordle).
// Format question : [énoncé, [4 options], index de la bonne réponse, explication]

const QUIZ_CATEGORIES = {
  culture: {
    nom: 'Culture générale', emoji: '🧠',
    questions: [
      ['Combien de continents y a-t-il sur Terre ?', ['5', '6', '7', '4'], 0, 'On compte généralement 5 continents habités (Afrique, Amérique, Asie, Europe, Océanie).'],
      ['Quel est le plus long fleuve d’Afrique ?', ['Le Nil', 'Le Congo', 'Le Niger', 'Le Zambèze'], 0, 'Le Nil s’étend sur environ 6 650 km.'],
      ['Combien de joueurs compte une équipe de football sur le terrain ?', ['11', '10', '12', '9'], 0, 'Chaque équipe aligne 11 joueurs, gardien compris.'],
      ['Quelle est la monnaie du Japon ?', ['Le yen', 'Le won', 'Le yuan', 'Le baht'], 0, 'Le yen (JPY) est la monnaie japonaise.'],
      ['Qui a peint La Joconde ?', ['Léonard de Vinci', 'Pablo Picasso', 'Vincent van Gogh', 'Michel-Ange'], 0, 'La Joconde (Mona Lisa) a été peinte par Léonard de Vinci.'],
      ['Combien de minutes y a-t-il dans une journée ?', ['1 440', '1 200', '1 240', '1 480'], 0, '24 heures × 60 minutes = 1 440 minutes.'],
      ['Quelle est la capitale de l’Australie ?', ['Canberra', 'Sydney', 'Melbourne', 'Perth'], 0, 'Canberra est la capitale, Sydney est la plus grande ville.'],
      ['Combien de cordes possède une guitare classique ?', ['6', '4', '5', '7'], 0, 'Une guitare classique a 6 cordes.'],
      ['Quel est le plus grand océan du monde ?', ['Le Pacifique', 'L’Atlantique', 'L’Indien', 'L’Arctique'], 0, 'Le Pacifique couvre environ un tiers de la surface du globe.'],
      ['Que signifie le sigle ADN ?', ['Acide désoxyribonucléique', 'Acide dinucléique', 'Assemblage de nucléotides', 'Acide de nutrition'], 0, 'L’ADN est l’acide désoxyribonucléique, support de l’information génétique.'],
    ],
  },
  histoire: {
    nom: 'Histoire', emoji: '🏛️',
    questions: [
      ['En quelle année a débuté la Révolution française ?', ['1789', '1776', '1804', '1848'], 0, 'La prise de la Bastille a lieu le 14 juillet 1789.'],
      ['Quel empereur a été exilé à Sainte-Hélène ?', ['Napoléon Ier', 'Charlemagne', 'Louis XIV', 'Jules César'], 0, 'Napoléon Ier y meurt en 1821.'],
      ['Quelle civilisation a construit les pyramides de Gizeh ?', ['Les Égyptiens', 'Les Romains', 'Les Grecs', 'Les Perses'], 0, 'Les pyramides de Gizeh datent de l’Égypte antique.'],
      ['Quelle guerre s’est terminée en 1945 ?', ['La Seconde Guerre mondiale', 'La Première Guerre mondiale', 'La guerre de Cent Ans', 'La guerre froide'], 0, 'L’armistice est signé en 1945.'],
      ['Qui a été le premier président des États-Unis ?', ['George Washington', 'Abraham Lincoln', 'Thomas Jefferson', 'John Adams'], 0, 'George Washington est élu en 1789.'],
      ['En quelle année l’homme a-t-il marché sur la Lune ?', ['1969', '1965', '1972', '1959'], 0, 'Neil Armstrong pose le pied sur la Lune en juillet 1969.'],
      ['Quelle cité antique a été ensevelie par l’éruption du Vésuve ?', ['Pompéi', 'Carthage', 'Athènes', 'Troie'], 0, 'Pompéi est détruite en 79 après J.-C.'],
      ['Qui a fondé l’Empire mongol ?', ['Gengis Khan', 'Attila', 'Saladin', 'Tamerlan'], 0, 'Gengis Khan unifie les tribus mongoles au XIIIe siècle.'],
      ['Quelle reine d’Égypte était liée à Jules César ?', ['Cléopâtre', 'Néfertiti', 'Hatchepsout', 'Néfertari'], 0, 'Cléopâtre VII a eu un fils avec Jules César.'],
      ['En quelle année est tombé le mur de Berlin ?', ['1989', '1979', '1991', '1985'], 0, 'Le mur tombe dans la nuit du 9 novembre 1989.'],
    ],
  },
  geographie: {
    nom: 'Géographie', emoji: '🌍',
    questions: [
      ['Quel est le plus haut sommet du monde ?', ['L’Everest', 'Le K2', 'Le mont Blanc', 'Le Kilimandjaro'], 0, 'L’Everest culmine à 8 849 mètres.'],
      ['Quelle est la capitale du Canada ?', ['Ottawa', 'Toronto', 'Montréal', 'Vancouver'], 0, 'Ottawa est la capitale fédérale du Canada.'],
      ['Quel est le plus grand désert chaud du monde ?', ['Le Sahara', 'Le Gobi', 'Le Kalahari', 'L’Atacama'], 0, 'Le Sahara s’étend sur le nord de l’Afrique.'],
      ['Quel pays est surnommé « le pays du Soleil-Levant » ?', ['Le Japon', 'La Chine', 'La Corée du Sud', 'La Thaïlande'], 0, '« Japon » signifie littéralement origine du soleil.'],
      ['Quel fleuve traverse Paris ?', ['La Seine', 'La Loire', 'Le Rhône', 'La Garonne'], 0, 'La Seine traverse Paris avant de se jeter dans la Manche.'],
      ['Quel est le plus petit pays du monde ?', ['Le Vatican', 'Monaco', 'Nauru', 'Malte'], 0, 'Le Vatican ne mesure que 0,44 km².'],
      ['Sur quel continent se trouve l’Égypte ?', ['L’Afrique', 'L’Asie', 'L’Europe', 'L’Océanie'], 0, 'L’Égypte se situe au nord-est de l’Afrique.'],
      ['Quelle mer borde le nord de la France ?', ['La Manche', 'La Méditerranée', 'La mer Noire', 'La Baltique'], 0, 'La Manche sépare la France du Royaume-Uni.'],
      ['Quel pays a la plus grande population du monde ?', ['L’Inde', 'La Chine', 'Les États-Unis', 'L’Indonésie'], 0, 'L’Inde a dépassé la Chine en 2023.'],
      ['Quelle ville italienne est bâtie sur une lagune de 118 îles ?', ['Venise', 'Rome', 'Naples', 'Florence'], 0, 'Venise est célèbre pour ses canaux et ses gondoles.'],
    ],
  },
  sciences: {
    nom: 'Sciences & Nature', emoji: '🔬',
    questions: [
      ['Quelle est la formule chimique de l’eau ?', ['H₂O', 'CO₂', 'O₂', 'NaCl'], 0, 'Une molécule d’eau comprend deux atomes d’hydrogène et un d’oxygène.'],
      ['Combien de planètes compte le système solaire ?', ['8', '9', '7', '10'], 0, 'Pluton a été classée planète naine en 2006.'],
      ['Quel gaz les plantes absorbent-elles pour la photosynthèse ?', ['Le dioxyde de carbone', 'L’oxygène', 'L’azote', 'L’hydrogène'], 0, 'Elles absorbent du CO₂ et rejettent de l’oxygène.'],
      ['Quel organe pompe le sang dans le corps ?', ['Le cœur', 'Le foie', 'Les poumons', 'Les reins'], 0, 'Le cœur est une pompe musculaire.'],
      ['Quelle est la vitesse de la lumière dans le vide, environ ?', ['300 000 km/s', '30 000 km/s', '3 000 km/s', '3 000 000 km/s'], 0, 'Environ 299 792 458 m/s.'],
      ['Quel scientifique a formulé la théorie de la relativité ?', ['Albert Einstein', 'Isaac Newton', 'Galilée', 'Marie Curie'], 0, 'Einstein publie la relativité restreinte en 1905.'],
      ['Quel élément chimique a pour symbole Fe ?', ['Le fer', 'Le fluor', 'Le phosphore', 'Le plomb'], 0, 'Fe vient du latin ferrum.'],
      ['Combien d’os compte le corps humain adulte ?', ['206', '300', '150', '250'], 0, 'Un adulte possède 206 os.'],
      ['Quel est le plus grand organe du corps humain ?', ['La peau', 'Le foie', 'Le cerveau', 'L’intestin'], 0, 'La peau est l’organe le plus étendu et le plus lourd.'],
      ['Quelle planète est surnommée « la planète rouge » ?', ['Mars', 'Vénus', 'Jupiter', 'Mercure'], 0, 'L’oxyde de fer donne sa couleur rouge à Mars.'],
    ],
  },
  sport: {
    nom: 'Sport', emoji: '⚽',
    questions: [
      ['Tous les combien d’années ont lieu les Jeux olympiques d’été ?', ['4 ans', '2 ans', '3 ans', '5 ans'], 0, 'Ils ont lieu tous les 4 ans.'],
      ['Quel pays a remporté le plus de Coupes du monde de football ?', ['Le Brésil', 'L’Allemagne', 'L’Italie', 'L’Argentine'], 0, 'Le Brésil en compte 5.'],
      ['Combien de joueurs compte une équipe de basketball sur le terrain ?', ['5', '6', '7', '4'], 0, 'Cinq joueurs par équipe sur le terrain.'],
      ['Dans quel sport utilise-t-on un volant ?', ['Le badminton', 'Le tennis', 'Le squash', 'Le ping-pong'], 0, 'Le volant est frappé avec une raquette de badminton.'],
      ['Qui a remporté la Coupe du monde 2022 ?', ['L’Argentine', 'La France', 'Le Brésil', 'Le Maroc'], 0, 'L’Argentine s’impose aux tirs au but face à la France.'],
      ['Quelle est la distance officielle d’un marathon ?', ['42,195 km', '40 km', '45 km', '41,5 km'], 0, 'Le marathon mesure 42,195 km.'],
      ['Dans quel sport réalise-t-on un « slam dunk » ?', ['Le basketball', 'Le football', 'Le tennis', 'Le handball'], 0, 'Le dunk est un smash au panier.'],
      ['Combien de trous compte un parcours de golf classique ?', ['18', '12', '9', '24'], 0, 'Un parcours classique comporte 18 trous.'],
      ['Quel pays a inventé le judo ?', ['Le Japon', 'La Chine', 'La Corée', 'Le Brésil'], 0, 'Le judo naît au Japon à la fin du XIXe siècle.'],
      ['Quelle discipline combine natation, vélo et course à pied ?', ['Le triathlon', 'Le décathlon', 'L’heptathlon', 'Le pentathlon'], 0, 'Le triathlon enchaîne ces trois épreuves.'],
    ],
  },
  cinema: {
    nom: 'Cinéma & Séries', emoji: '🎬',
    questions: [
      ['Qui a réalisé le film Titanic ?', ['James Cameron', 'Steven Spielberg', 'Christopher Nolan', 'Ridley Scott'], 0, 'James Cameron a réalisé Titanic en 1997.'],
      ['Quel acteur incarne Iron Man dans le MCU ?', ['Robert Downey Jr.', 'Chris Evans', 'Chris Hemsworth', 'Mark Ruffalo'], 0, 'Robert Downey Jr. prête ses traits à Tony Stark.'],
      ['Quelle saga met en scène la famille Skywalker ?', ['Star Wars', 'Le Seigneur des anneaux', 'Harry Potter', 'Matrix'], 0, 'Les Skywalker sont au cœur de Star Wars.'],
      ['Quel est le nom du sorcier créé par J. K. Rowling ?', ['Harry Potter', 'Merlin', 'Gandalf', 'Luke Skywalker'], 0, 'Harry Potter est le héros de la saga du même nom.'],
      ['Dans Le Roi Lion, quel est le nom du lionceau principal ?', ['Simba', 'Mufasa', 'Scar', 'Timon'], 0, 'Simba devient roi après Mufasa.'],
      ['Qui a réalisé Inception et Oppenheimer ?', ['Christopher Nolan', 'Quentin Tarantino', 'Martin Scorsese', 'Denis Villeneuve'], 0, 'Christopher Nolan est un réalisateur britannico-américain.'],
      ['Quel film d’animation Pixar met en scène les émotions de Riley ?', ['Vice-versa', 'Là-haut', 'Coco', 'Cars'], 0, 'Vice-versa (Inside Out) personnifie les émotions.'],
      ['Quelle série met en scène Eleven et le Demogorgon ?', ['Stranger Things', 'The Walking Dead', 'Breaking Bad', 'Lost'], 0, 'Stranger Things se déroule dans les années 1980.'],
      ['Quel acteur joue Jack dans Titanic ?', ['Leonardo DiCaprio', 'Brad Pitt', 'Johnny Depp', 'Matt Damon'], 0, 'Leonardo DiCaprio incarne Jack Dawson.'],
      ['Dans quel pays se déroule l’action de Demon Slayer ?', ['Le Japon', 'La Chine', 'La Corée', 'La France'], 0, 'L’histoire se déroule dans le Japon de l’ère Taishō.'],
    ],
  },
  musique: {
    nom: 'Musique', emoji: '🎵',
    questions: [
      ['Combien de touches noires compte un piano standard ?', ['36', '30', '40', '25'], 0, 'Un piano de 88 touches a 52 blanches et 36 noires.'],
      ['Quel instrument possède 47 cordes et 7 pédales ?', ['La harpe', 'Le piano', 'Le violon', 'La guitare'], 0, 'La harpe de concert possède 47 cordes et 7 pédales.'],
      ['Qui a composé la Neuvième Symphonie avec l’Ode à la joie ?', ['Beethoven', 'Mozart', 'Bach', 'Chopin'], 0, 'Ludwig van Beethoven l’achève en 1824.'],
      ['Quel groupe britannique a sorti l’album Let It Be ?', ['The Beatles', 'The Rolling Stones', 'Queen', 'Pink Floyd'], 0, 'Let It Be est le dernier album studio des Beatles.'],
      ['Quelle est la voix féminine la plus aiguë ?', ['Le soprano', 'L’alto', 'Le ténor', 'La basse'], 0, 'Le soprano est la voix féminine la plus haute.'],
      ['Qui est surnommé « le roi de la pop » ?', ['Michael Jackson', 'Elvis Presley', 'Prince', 'Freddie Mercury'], 0, 'Michael Jackson est surnommé le roi de la pop.'],
      ['Combien de lignes compte une portée musicale ?', ['5', '4', '6', '7'], 0, 'Une portée comporte cinq lignes.'],
      ['Quel rappeur a sorti l’album The Marshall Mathers LP ?', ['Eminem', 'Drake', 'Jay-Z', 'Kanye West'], 0, 'Eminem a sorti cet album en 2000.'],
      ['Quel instrument à vent en bois utilise une anche simple ?', ['La clarinette', 'La trompette', 'Le trombone', 'Le tuba'], 0, 'La clarinette est en bois et possède une anche simple.'],
      ['Quelle chanteuse interprète Rolling in the Deep ?', ['Adele', 'Beyoncé', 'Rihanna', 'Taylor Swift'], 0, 'Adele l’a sortie en 2010.'],
    ],
  },
  jeuxvideo: {
    nom: 'Jeux vidéo', emoji: '🎮',
    questions: [
      ['Quel plombier est la mascotte de Nintendo ?', ['Mario', 'Sonic', 'Link', 'Pikachu'], 0, 'Mario est la mascotte de Nintendo.'],
      ['Dans quel jeu construit-on avec des blocs et affronte-t-on le Creeper ?', ['Minecraft', 'Roblox', 'Fortnite', 'Terraria'], 0, 'Le Creeper est l’un des monstres emblématiques de Minecraft.'],
      ['Quel jeu de bataille royale a été créé par Epic Games ?', ['Fortnite', 'PUBG', 'Apex Legends', 'Warzone'], 0, 'Fortnite est sorti en 2017.'],
      ['Quel personnage est le héros de The Legend of Zelda ?', ['Link', 'Zelda', 'Ganondorf', 'Kirby'], 0, 'Link est le héros, Zelda la princesse.'],
      ['Combien de cases compte un échiquier ?', ['64', '81', '100', '49'], 0, '8 × 8 = 64 cases.'],
      ['Dans Pokémon, quel est le type de Pikachu ?', ['Électrique', 'Feu', 'Eau', 'Plante'], 0, 'Pikachu est de type Électrique.'],
      ['Quelle entreprise a créé la PlayStation ?', ['Sony', 'Nintendo', 'Microsoft', 'Sega'], 0, 'Sony a lancé la PlayStation en 1994 au Japon.'],
      ['Quel jeu consiste à aligner des blocs colorés avant qu’ils ne s’empilent ?', ['Tetris', 'Pac-Man', 'Space Invaders', 'Pong'], 0, 'Tetris a été créé en 1984.'],
      ['Dans Among Us, qui sont les méchants ?', ['Les imposteurs', 'Les crewmates', 'Les animaux', 'Les robots'], 0, 'Les imposteurs éliminent les membres de l’équipage.'],
      ['Quel est le nom du hérisson bleu de Sega ?', ['Sonic', 'Tails', 'Knuckles', 'Shadow'], 0, 'Sonic est la mascotte de Sega.'],
    ],
  },
  drapeaux: {
    nom: 'Drapeaux', emoji: '🚩',
    questions: [
      ['Quel pays correspond à ce drapeau ? 🇫🇷', ['La France', 'L’Italie', 'L’Espagne', 'La Belgique'], 0, 'Bleu, blanc, rouge en bandes verticales.'],
      ['Quel pays correspond à ce drapeau ? 🇯🇵', ['Le Japon', 'La Chine', 'La Corée du Sud', 'Le Vietnam'], 0, 'Un disque rouge sur fond blanc.'],
      ['Quel pays correspond à ce drapeau ? 🇧🇷', ['Le Brésil', 'L’Argentine', 'Le Portugal', 'La Colombie'], 0, 'Fond vert, losange jaune et globe bleu.'],
      ['Quel pays correspond à ce drapeau ? 🇨🇦', ['Le Canada', 'Les États-Unis', 'Le Royaume-Uni', 'L’Australie'], 0, 'Une feuille d’érable rouge sur fond blanc.'],
      ['Quel pays correspond à ce drapeau ? 🇩🇪', ['L’Allemagne', 'La Belgique', 'L’Autriche', 'Les Pays-Bas'], 0, 'Noir, rouge et or en bandes horizontales.'],
      ['Quel pays correspond à ce drapeau ? 🇮🇹', ['L’Italie', 'Le Mexique', 'L’Irlande', 'La Hongrie'], 0, 'Vert, blanc, rouge en bandes verticales.'],
      ['Quel pays correspond à ce drapeau ? 🇬🇧', ['Le Royaume-Uni', 'L’Australie', 'La Nouvelle-Zélande', 'Le Danemark'], 0, 'L’Union Jack rassemble les croix des îles Britanniques.'],
      ['Quel pays correspond à ce drapeau ? 🇨🇭', ['La Suisse', 'L’Autriche', 'Le Danemark', 'La Géorgie'], 0, 'Une croix blanche sur fond rouge carré.'],
      ['Quel pays correspond à ce drapeau ? 🇸🇳', ['Le Sénégal', 'Le Mali', 'La Guinée', 'Le Cameroun'], 0, 'Vert, jaune, rouge avec une étoile verte au centre.'],
      ['Quel pays correspond à ce drapeau ? 🇨🇮', ['La Côte d’Ivoire', 'L’Irlande', 'L’Italie', 'Le Niger'], 0, 'Orange, blanc, vert en bandes verticales.'],
      ['Quel pays correspond à ce drapeau ? 🇿🇦', ['L’Afrique du Sud', 'Le Kenya', 'Le Malawi', 'Le Zimbabwe'], 0, 'Le drapeau arc-en-ciel sud-africain.'],
      ['Quel pays correspond à ce drapeau ? 🇲🇦', ['Le Maroc', 'La Tunisie', 'L’Algérie', 'La Libye'], 0, 'Une étoile verte à cinq branches sur fond rouge.'],
      ['Quel pays correspond à ce drapeau ? 🇦🇷', ['L’Argentine', 'L’Uruguay', 'Le Honduras', 'Le Salvador'], 0, 'Trois bandes bleu clair et blanc avec le Soleil de Mai.'],
      ['Quel pays correspond à ce drapeau ? 🇦🇺', ['L’Australie', 'La Nouvelle-Zélande', 'Les Fidji', 'Tuvalu'], 0, 'L’Union Jack et les étoiles de la Croix du Sud.'],
      ['Quel pays correspond à ce drapeau ? 🇰🇷', ['La Corée du Sud', 'La Corée du Nord', 'Le Japon', 'Taïwan'], 0, 'Le Taegeuk rouge et bleu entouré de quatre trigrammes.'],
      ['Quel pays correspond à ce drapeau ? 🇵🇹', ['Le Portugal', 'L’Espagne', 'L’Italie', 'Le Brésil'], 0, 'Vert et rouge avec les armes du Portugal.'],
    ],
  },
};

function normalizeCategoryQuery(raw) {
  const s = String(raw || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  if (!s) return null;
  const keys = Object.keys(QUIZ_CATEGORIES);
  if (keys.includes(s)) return s;
  if (['geo', 'geographie', 'geography', 'pays', 'monde'].includes(s)) return 'geographie';
  if (['culture', 'general', 'generale', 'culturegenerale', 'cg'].includes(s)) return 'culture';
  if (['histoire', 'history', 'hist'].includes(s)) return 'histoire';
  if (['science', 'sciences', 'nature', 'sci'].includes(s)) return 'sciences';
  if (['sport', 'sports'].includes(s)) return 'sport';
  if (['cinema', 'film', 'films', 'serie', 'series', 'cinema series'].includes(s)) return 'cinema';
  if (['musique', 'music', 'mus'].includes(s)) return 'musique';
  if (['jeuxvideo', 'jeux video', 'jv', 'gaming', 'jeu video', 'jeux'].includes(s)) return 'jeuxvideo';
  if (['drapeau', 'drapeaux', 'flag', 'flags', 'pays drapeaux'].includes(s)) return 'drapeaux';
  for (const k of keys) {
    const cat = QUIZ_CATEGORIES[k];
    if (cat && cat.nom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === s) return k;
  }
  return null;
}

const ENIGMES = [
  { q: 'J’ai des villes mais pas de maisons, des forêts mais pas d’arbres, des rivières mais pas d’eau. Qui suis-je ?', indice: 'On me déplie pour trouver son chemin.', reponses: ['une carte', 'carte', 'la carte', 'un plan', 'plan'] },
  { q: 'Je parle toutes les langues mais je n’ai pas de bouche. Qui suis-je ?', indice: 'Dans la montagne, on m’entend deux fois.', reponses: ['un echo', 'echo', 'l echo', 'lecho'] },
  { q: 'Plus il y en a, moins on voit. Qu’est-ce que c’est ?', indice: 'La lumière la chasse.', reponses: ['l obscurite', 'obscurite', 'le noir', 'noir', 'les tenebres', 'tenebres', 'la nuit'] },
  { q: 'Qu’est-ce qui grandit quand on le partage ?', indice: 'Ce n’est pas un objet, c’est un sentiment.', reponses: ['le bonheur', 'bonheur', 'l amour', 'amour', 'la joie', 'joie'] },
  { q: 'J’ai un cœur qui ne bat pas et une maison sans fenêtres. Qui suis-je ?', indice: 'On me croque.', reponses: ['une pomme', 'pomme', 'la pomme'] },
  { q: 'Je monte et je descends sans jamais bouger. Qui suis-je ?', indice: 'On m’emprunte dans un immeuble.', reponses: ['un escalier', 'escalier', 'les escaliers', 'escaliers', 'l escalier'] },
  { q: 'J’ai quatre pieds mais je ne marche pas. Qui suis-je ?', indice: 'On y mange souvent.', reponses: ['une table', 'table', 'la table'] },
  { q: 'Je suis plein de trous mais je retiens l’eau. Qui suis-je ?', indice: 'Utile pour la vaisselle.', reponses: ['une eponge', 'eponge', 'l eponge'] },
  { q: 'Quel mois a 28 jours ?', indice: 'La réponse n’est pas février !', reponses: ['tous', 'tous les mois', 'chaque mois', 'tous les mois en ont 28', 'tous les mois ont 28 jours'] },
  { q: 'Je vole sans ailes et je pleure sans yeux. Qui suis-je ?', indice: 'Je suis dans le ciel et je donne la pluie.', reponses: ['un nuage', 'nuage', 'les nuages', 'nuages'] },
  { q: 'Plus je suis chaud, plus je suis frais. Qui suis-je ?', indice: 'On me sort du four.', reponses: ['le pain', 'pain', 'un pain', 'la baguette', 'baguette'] },
  { q: 'Je suis rond, je tourne et on me frappe pour avancer. Qui suis-je ?', indice: 'On me trouve sur un terrain de football.', reponses: ['un ballon', 'ballon', 'le ballon', 'ballon de foot', 'ballon de football', 'un ballon de foot'] },
  { q: 'J’ai des aiguilles mais je ne couds pas. Qui suis-je ?', indice: 'Je donne l’heure.', reponses: ['une horloge', 'horloge', 'une montre', 'montre', 'l horloge'] },
  { q: 'Je cours sans jambes et je murmure sans bouche. Qui suis-je ?', indice: 'Je finis souvent dans la mer.', reponses: ['une riviere', 'riviere', 'un fleuve', 'fleuve', 'un ruisseau', 'ruisseau', 'la riviere'] },
  { q: 'Qu’est-ce qui est à toi mais que les autres utilisent plus que toi ?', indice: 'On l’entend quand on t’appelle.', reponses: ['mon prenom', 'prenom', 'ton prenom', 'le prenom', 'mon nom', 'nom', 'ton nom'] },
  { q: 'J’ai une tête et une queue mais pas de corps. Qui suis-je ?', indice: 'On me lance pour jouer à pile ou face.', reponses: ['une piece', 'piece', 'une piece de monnaie', 'piece de monnaie', 'la piece', 'une piece de monnaie'] },
  { q: 'Je suis toujours devant toi mais tu ne peux jamais m’atteindre. Qui suis-je ?', indice: 'Je commence demain.', reponses: ['l avenir', 'avenir', 'le futur', 'futur', 'mon avenir', 'ton avenir'] },
  { q: 'Je suis une maison pour les oiseaux mais je n’ai ni porte ni fenêtre. Qui suis-je ?', indice: 'On me trouve dans les arbres.', reponses: ['un nid', 'nid', 'le nid'] },
  { q: 'Plus on me lave, plus je deviens sale. Qui suis-je ?', indice: 'On m’utilise avec de l’eau et du savon.', reponses: ['une eponge', 'eponge', 'l eponge'] },
  { q: 'Je n’ai pas de jambes mais je voyage tout autour du monde. Qui suis-je ?', indice: 'On me met sur une enveloppe.', reponses: ['un timbre', 'timbre', 'le timbre', 'une lettre', 'lettre'] },
];

// Mots de 5 lettres pour le Wordle (sans accents). Les longueurs sont filtrées.
const WORDS5 = [
  // base issue de lib/mots.json
  'fruit', 'chien', 'paris', 'arbre', 'foret', 'ocean', 'ecole', 'ville', 'avion', 'train', 'piano', 'danse', 'livre', 'poeme', 'amour', 'robot', 'magie', 'reine', 'porte', 'temps', 'heure', 'annee', 'fleur', 'neige', 'pluie', 'orage', 'glace', 'terre',
  // banque complémentaire
  'abri', 'actif', 'adieu', 'agile', 'aigle', 'aimer', 'ainsi', 'alors', 'ambre', 'angle', 'appel', 'appui', 'armer', 'armee', 'arome', 'arret', 'assez', 'atome', 'atout', 'avoir',
  'bague', 'balle', 'bande', 'barbe', 'baron', 'barre', 'baton', 'biere', 'bilan', 'bijou', 'blanc', 'boire', 'boite', 'bourg', 'brave', 'brise', 'bruit', 'brume', 'bulle', 'butin',
  'calme', 'canal', 'canon', 'carte', 'casque', 'cause', 'chaine', 'chair', 'chant', 'chaud', 'chene', 'choix', 'chose', 'cinema', 'clair', 'clown', 'coeur', 'colere', 'comme', 'conte',
  'corde', 'corps', 'coupe', 'court', 'crabe', 'craie', 'crane', 'creer', 'creme', 'crete', 'crime', 'croix', 'cuire', 'danse', 'debat', 'debut', 'dehors', 'demain', 'dense', 'depart',
  'dessin', 'destin', 'devant', 'devoir', 'dinde', 'disque', 'doigt', 'doute', 'doux', 'drole', 'duree', 'eclair', 'ecran', 'ecrire', 'effort', 'eglise', 'eleve', 'enfer', 'enfin', 'envie',
  'epice', 'esprit', 'essai', 'etage', 'etude', 'exact', 'fable', 'facile', 'faire', 'ferme', 'fille', 'finir', 'forge', 'forme', 'foule', 'front', 'fumee', 'garde', 'geler', 'geste',
  'glace', 'gloire', 'gorge', 'grace', 'grain', 'grand', 'guerre', 'guide', 'haine', 'herbe', 'heure', 'hiver', 'homme', 'honte', 'huile', 'image', 'jaune', 'jeter', 'jeune', 'jouer',
  'juste', 'laine', 'lampe', 'lance', 'larme', 'latin', 'laver', 'lecon', 'leger', 'lettre', 'lever', 'libre', 'lieue', 'ligne', 'livre', 'lourd', 'lueur', 'lundi', 'lutte', 'maire',
  'malin', 'maman', 'marin', 'matin', 'merci', 'metal', 'metier', 'mettre', 'mille', 'mince', 'monde', 'mort', 'muet', 'nager', 'navire', 'niche', 'niece', 'niveau', 'nombre', 'nuage',
  'objet', 'odeur', 'ombre', 'ongle', 'orage', 'ordre', 'page', 'paire', 'panne', 'passe', 'payer', 'peine', 'petit', 'phare', 'place', 'plage', 'plaie', 'plein', 'plomb', 'pluie',
  'plume', 'poche', 'poids', 'poing', 'point', 'poire', 'pomme', 'poste', 'pouce', 'poule', 'preuve', 'prise', 'puits', 'punir', 'quand', 'quart', 'queue', 'radio', 'raison', 'rayon',
  'refus', 'reine', 'reine', 'renne', 'repas', 'repos', 'reste', 'roche', 'roman', 'route', 'ruine', 'sable', 'sain', 'salle', 'salon', 'sapin', 'satin', 'sauver', 'savon', 'scene',
  'selon', 'seuil', 'singe', 'sobre', 'sobre', 'soir', 'selle', 'sente', 'serre', 'sigle', 'silex', 'singe', 'sirop', 'societe', 'soeur', 'souci', 'soupe', 'souris', 'stade', 'sucre',
  'suite', 'sujet', 'table', 'tache', 'tante', 'tasse', 'tache', 'tigre', 'titre', 'toile', 'tombe', 'total', 'trace', 'train', 'tribu', 'trou', 'truc', 'utile', 'vague', 'valeur', 'valise',
  'vaste', 'veine', 'vendre', 'venir', 'verre', 'vertu', 'veste', 'ville', 'vingt', 'vitre', 'vivre', 'voile', 'voler', 'volcan', 'volume', 'voter', 'vraie', 'wagon', 'zebre',
].filter((w) => /^[a-z]{5}$/.test(w));

module.exports = { QUIZ_CATEGORIES, normalizeCategoryQuery, ENIGMES, WORDS5: [...new Set(WORDS5)] };
