/** To choose from as the language of somebody. */
export const LANGUAGES: Array<{ value: string; label: string }> = [
  { value: 'en-US', label: 'English' },
  { value: 'en-GB', label: 'British English' },
  { value: 'nl-NL', label: 'Dutch' },
  { value: 'de-DE', label: 'German' },
  { value: 'fr-FR', label: 'French' },
  { value: 'es-ES', label: 'Spanish' },
];
export const languageName = (code: string): string => LANGUAGES.find((l) => l.value === code)?.label ?? code;

/** Read aloud for a voice profile: about five seconds each, with most sounds of the language in them. */
const SENTENCES: Record<string, string[]> = {
  en: [
    'On Sunday morning we walked along the river and had coffee in a small place by the bridge.',
    'Could you check whether the train to the coast still leaves at quarter past eight tonight?',
    'My neighbour grows tomatoes, beans and yellow flowers in the garden behind the house.',
    'Please open the window for a while, because it is getting rather warm in this room.',
    'I put the keys, my glasses and a thick book in the blue bag next to the door.',
    'When the weather clears up this afternoon, we will take the dog out through the woods.',
  ],
  nl: [
    'Op zondagochtend liepen we langs de rivier en dronken we koffie in een klein huis bij de brug.',
    'Kun je even kijken of de trein naar de kust vanavond nog om kwart over acht vertrekt?',
    'Mijn buurvrouw kweekt tomaten, bonen en gele bloemen in de tuin achter het huis.',
    'Zet het raam maar een tijdje open, want het wordt behoorlijk warm in deze kamer.',
    'Ik heb de sleutels, mijn bril en een dik boek in de blauwe tas naast de deur gelegd.',
    'Als het vanmiddag opklaart, gaan we met de hond een flink stuk door het bos wandelen.',
  ],
  de: [
    'Am Sonntagmorgen gingen wir am Fluss entlang und tranken Kaffee in einem kleinen Haus an der Brücke.',
    'Kannst du kurz nachsehen, ob der Zug an die Küste heute Abend noch um Viertel nach acht fährt?',
    'Meine Nachbarin zieht Tomaten, Bohnen und gelbe Blumen im Garten hinter dem Haus.',
    'Mach bitte für eine Weile das Fenster auf, denn in diesem Zimmer wird es ziemlich warm.',
    'Ich habe die Schlüssel, meine Brille und ein dickes Buch in die blaue Tasche neben der Tür gelegt.',
    'Wenn es heute Nachmittag aufklart, gehen wir mit dem Hund ein gutes Stück durch den Wald.',
  ],
  fr: [
    'Dimanche matin, nous avons marché le long de la rivière et bu un café dans une petite maison près du pont.',
    'Peux-tu regarder si le train pour la côte part encore ce soir à huit heures et quart ?',
    'Ma voisine fait pousser des tomates, des haricots et des fleurs jaunes dans le jardin derrière la maison.',
    'Ouvre un peu la fenêtre, s’il te plaît, car il commence à faire vraiment chaud dans cette pièce.',
    'J’ai mis les clés, mes lunettes et un gros livre dans le sac bleu à côté de la porte.',
    'Si le temps se dégage cet après-midi, nous irons nous promener dans la forêt avec le chien.',
  ],
  es: [
    'El domingo por la mañana caminamos junto al río y tomamos café en una casa pequeña cerca del puente.',
    '¿Puedes mirar si el tren a la costa todavía sale esta noche a las ocho y cuarto?',
    'Mi vecina cultiva tomates, judías y flores amarillas en el jardín que hay detrás de la casa.',
    'Abre la ventana un rato, por favor, porque empieza a hacer bastante calor en esta habitación.',
    'He dejado las llaves, mis gafas y un libro grueso en la bolsa azul que está al lado de la puerta.',
    'Si esta tarde se despeja el cielo, daremos un buen paseo por el bosque con el perro.',
  ],
};
export const sentencesFor = (language: string): string[] => SENTENCES[language.slice(0, 2).toLowerCase()] ?? SENTENCES.en;
