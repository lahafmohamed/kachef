# Aube : les règles de l'interface

L'app prend la lumière de l'heure : des feuilles blanches posées sur un ciel du matin, une seule couleur à toucher (le lagon), un petit soleil pour la progression. La nuit, c'est le même paysage de nuit.

Le cadre est calme. La richesse va à ce que les chefs viennent voir : les visages, les prénoms, les jours, les chiffres. Devant une boîte, une étiquette ou une couleur, une seule question : si je la retire, est-ce qu'on perd quelque chose ? Si non, elle part.

## Écrans de référence

| Modèle | Fichier | À prendre |
| --- | --- | --- |
| Liste | `client/src/pages/Members.jsx` | en-tête, recherche + filtres, pastilles, feuille, onglets de feuille, lignes, tableau large |
| Fiche | `client/src/pages/MemberDetail.jsx` | `DetailHeader`, `DetailSheet`, `Figures`, onglets, cartes à plat sur téléphone |
| Formulaire | `client/src/components/MemberForm.jsx` | sections, écarts, pied collé |
| Liste datée | `client/src/pages/Sessions.jsx` | mois en titres, `DayMark`, une ligne discrète, une seule ligne ambre pour ce qui reste à faire, taux et barre fine |
| Chiffres et mouvements | `client/src/components/SessionExpenses.jsx` | `Figures`, puis les lignes et « Ajouter … » |
| Plan de l'année | `client/src/pages/Branches.jsx` | douze mois en points, puis les lignes du mois choisi |
| Écran de travail | `client/src/pages/SessionDetail.jsx`, `components/RollCall.jsx` | gestes d'un doigt, barre du bas |
| Vue d'ensemble | `client/src/pages/Dashboard.jsx` | paysage, chiffres, blocs, courbe |

## Couleurs (toujours par les jetons de `index.css`)

- Fond `bg-background`. Feuille ou carte `bg-card` + `shadow-sm`, **sans contour**. Dans une feuille, un groupe se pose sur `bg-field rounded-xl`, jamais une carte dans une carte.
- Deux encres : `text-foreground` et `text-muted-foreground`. Pas de gris intermédiaire, pas d'opacité sur du texte.
- `bg-primary` : l'action principale de l'écran, une seule. `text-primary` : un lien, une action discrète.
- Un choix parmi plusieurs est à l'encre : pastille `bg-foreground text-background` (`ChipRow`) ou trait d'encre sous l'onglet.
- `bg-sun` : la progression et le repère d'aujourd'hui, jamais du texte.
- `success`, `warning`, `destructive`, `info` : seulement quand il y a quelque chose à savoir ou à faire. Dans une ligne, un mot de couleur (`text-[0.8125rem] font-semibold text-warning`) plutôt qu'une étiquette ; au plus une étiquette par ligne.
- Les six teintes (`tint-1..6`) : visages et tuiles d'icône seulement, par `Avatar` et `IconTile`. Elles ne veulent rien dire. Jamais `className="bg-secondary …"` sur un `Avatar`.
- Interdits : couleur en dur, dégradé, lueur, contour coloré autour d'une carte, bandeau de couleur en haut d'une carte, bandeau gris derrière un titre de groupe.

## Texte

- Titre de page : `PageHeader`. Titre de section : `text-[1.0625rem] font-semibold`. Titre d'un groupe dans une liste (mois, فرقة) : `text-sm font-semibold`, sans fond.
- Nom ou titre d'une ligne : `text-[1.0625rem] font-medium leading-snug`, `sm:text-[0.9375rem]`. Ligne dessous : `text-[0.8125rem] text-muted-foreground`.
- Chiffre clé : `text-[1.625rem] font-semibold tracking-[-0.025em]`, son nom au-dessus en 13px. Pas de `tabular-nums` sur un grand chiffre : le « 1 » y prend un pied.
- Graisses 400, 500, 600. Jamais `font-bold`, capitales, `tracking-wide`, italique. Rien sous 12px, sauf un compteur (11px).
- Un nom de personne ou un titre n'est jamais coupé : il passe à la ligne. Un nom arabe dans la page française (et l'inverse) va dans `<bdi>`.
- Chiffres latins dans les deux langues, `tabular-nums` dès qu'ils s'alignent.
- Boutons et libellés : le mot juste, court, sans point final ni point d'exclamation.

## Pièces communes (`components/ui.jsx` sauf mention)

| Pièce | Rôle |
| --- | --- |
| `PageHeader … beside` | titre, résumé **chiffré** en description, actions. Les titres voisins n'apparaissent que là où il n'y a pas de menu latéral |
| `HeaderAction` | action d'en-tête : tuile d'icône sur téléphone, icône et mot ensuite. L'action de la page : `variant="default"`, en dernier |
| `ExportPdfButton … compact` | « Télécharger » dans un en-tête (`size="sm"` dans une carte) |
| `SearchInput`, `FilterButton` | recherche, puis les filtres dans une feuille (`Dialog`) avec « Voir n … » en pied |
| `ChipRow` | le filtre qu'on change tout le temps (la فرقة, le type) |
| `FilterChips` | les filtres actifs, chacun retirable |
| `PageSheet` | la feuille d'une liste : bord à bord et jusqu'au pied de l'écran sur téléphone, même pour trois lignes ; carte ensuite |
| `SheetTabs` | première ligne de la feuille : les 2 à 4 questions posées à la liste, avec leurs nombres |
| `DetailHeader`, `DetailSheet` | haut et corps d'une fiche. Dans `DetailSheet`, une `Card` s'aplatit seule sur téléphone (`data-card="keep"` pour l'éviter) |
| `Figures`, `Figure` | les chiffres clés : deux par deux sur téléphone, une bande ensuite |
| `UnderlineTabs` (`MemberParts`) | onglets qui changent de panneau |
| `DayMark` | le jour en tête d'une ligne datée |
| `MetaParts`, `Sep` | la ligne « 13 ans · برية · Alghadir ». Le point est peint et disparaît quand la ligne se coupe : jamais `' · '` écrit à la main |
| `ITEM_LINE`, `ROW_LINE` | le filet entre deux lignes : `<li>`, `<td>` |
| `IconTile tint={n}` | une icône dans sa tuile teintée |
| `EntriesCard`, `EntryLine` (`Entries.jsx`) | une liste de mouvements d'argent : titre et total, une ligne par mouvement (tuile, texte, montant), « Ajouter … » en dernier. Pour une autre courte liste (fichiers) : `ENTRY_LINE`, `ENTRY_TAP`, `AddLine` |
| `Fact`, `FactGroup`, `FileGroup` (`MemberParts`) | les renseignements d'une fiche : nom du champ au-dessus de sa valeur, deux colonnes ; un champ vide se dit « — » |
| `SkeletonPage`, `ListSkeleton` | la forme de la page, ou de sa liste, pendant qu'elle charge. Une fiche : `<SkeletonPage detail />` |
| `ChoiceChip` | une réponse parmi plusieurs dans un formulaire, à l'encre une fois choisie |
| `ProgressBar sun` | la progression dont parle l'écran (plan réalisé, مطالب acquis) ; sans `sun`, une mesure ordinaire |
| `data-dock` | une barre d'actions propre à l'écran (appel, évaluation, sélection) : elle prend la place de la barre d'onglets sur téléphone, mêmes marges et même arrondi (`MemberBulkBar.jsx`) |
| `Dialog` | feuille du bas sur téléphone, fenêtre ensuite |
| `PageScope` | le قسم choisi, que `PageHeader` écrit au-dessus du titre sur téléphone : là, aucun menu latéral ne le rappelle |

## Navigation

Tout part de `client/src/lib/nav.js`. Chaque page allume **une seule** entrée ; une nouvelle page s'ajoute à `SIDE_CLUSTERS` et à `MENU_PAGES`.

- **Ordinateur** : une feuille blanche posée sur le ciel, à 12px des bords. Toutes les pages y sont, à un clic, groupées par des écarts et sans titres de groupe : l'accueil ; les personnes ; les séances ; l'agenda ; l'argent et les chefs ; puis les فرق, repliables, avec leur effectif. La page ouverte : fond `bg-primary-soft`, icône et mot en lagon. Le compte et la cloche sont au pied. Sur un petit ordinateur (1024 × 640), les onze pages tiennent sans défiler : `--side-row` et `--side-gap` se resserrent.
- **Téléphone** : quatre places de même largeur : accueil, membres, agenda, menu. Pas de bouton « Appel », retiré à la demande de l'utilisateur : les séances s'ouvrent depuis « Menu ». « Menu » ouvre toutes les pages en grille de trois colonnes, le choix du قسم au-dessus, le compte en dessous.
- Une pastille de nombre veut dire « non lu », rien d'autre.

## Modèles

**Liste, téléphone.** Titre et voisins ; dessous, le résumé chiffré à gauche et les actions en tuiles à droite ; recherche + bouton filtres ; une rangée de pastilles ; la feuille blanche jusqu'en bas. Dans la feuille : `SheetTabs`, puis les lignes. Toute la ligne ouvre la fiche ; au plus une action à droite.

**Liste, ordinateur.** Les mêmes pièces ; un ou deux filtres très utilisés peuvent rester à côté de la recherche en `FilterSelect`. La feuille est une carte. Un tableau quand on compare des colonnes, sinon des lignes.

**Fiche.** Retour et actions ; visage (72px) ou tuile (56px), nom, ligne qui situe ; puis `DetailSheet` : contacts, alertes, `Figures`, onglets, contenu. Une section = une `Card` avec son titre.

**Formulaire.** `Dialog`. Sections séparées par un filet, `space-y-4`, grilles `gap-x-3 gap-y-4`. Libellé au-dessus, aide dessous, erreur à la place de l'aide. L'enregistrement reste dans le pied collé.

**Écran vide.** `EmptyState` : une icône, une phrase, l'action qui remplit l'écran.

**Chargement.** La page garde sa forme : ce qu'on connaît déjà (titre, recherche, paysage de l'accueil) est là tout de suite, le reste est un gris à la place exacte de ce qui vient.

**Paysage de l'accueil.** Le titre reste sur le ciel, jamais sur la montagne : l'image large sert dès 640px, coupée par sa droite, et se retourne en arabe.

**Appel.** Toucher un nom marque l'enfant présent, retoucher le remet absent ; excusé, motif et argent sont derrière « ··· ». L'argent ne se montre que pour qui est venu, sauf quand la liste est réduite aux cotisations dues. « Valider » est dans la barre du bas sur téléphone, dans la carte et sous une longue liste sur ordinateur (`AttendanceLock`, `place`).

## Pièges déjà rencontrés

- `rtl:` de Tailwind suit la direction **de l'élément** : avec `dir="auto"` il se trompe de côté. Pour suivre la page : `in-[[dir=rtl]]:text-right`.
- Un champ écrit à 16px sur téléphone (sinon iOS agrandit la page) et à 14px ensuite. Une autre taille se donne deux fois (`text-lg sm:text-lg`), et un `Select` en forme de pastille porte son propre `text-sm`.
- Un champ ouvert à la place de son bouton (le montant d'une ligne) porte `data-inline-field` : Échap lui appartient, et toucher ailleurs ne fait que le fermer.
- Une page qui réécrit son adresse (`?b=` des فرق) marque ce qu'elle écrit (`state: { written: true }`) : l'adresse arrive un instant plus tard, et la suivre ramènerait à l'écran d'avant.
- Deux copies d'un même composant selon l'écran (`lg:hidden` et `hidden lg:block`) existent en même temps : une seule doit ouvrir une fenêtre d'elle-même.

## Toujours

- Français et arabe, droite à gauche : propriétés logiques seulement (`ms- me- ps- pe- start- end- inset-s-`), flèches `rtl:rotate-180`.
- Jour et nuit : par les jetons, jamais `dark:` pour une couleur de texte ou de fond.
- Cible de 44px sur téléphone. `focus-ring` sur tout ce qui se touche. Un bouton-icône porte un `aria-label`.
- Contraste 4,5:1 pour le texte, 3:1 pour les gros chiffres et les contours de champ.
- Le logo est l'emblème à plat. L'insigne émaillé des prototypes n'était qu'une illustration : il n'entre pas dans l'app.
- Mouvement : 120 à 220 ms, seulement couleur, opacité, déplacement court ; rien qui boucle.
- Les feuilles PDF (`/print/…`, `PrintReport.jsx`, `.print-light`) gardent leur ancien dessin. Un nouveau jeton est aussi figé dans `.print-light`.
