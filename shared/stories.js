// Built-in "weird stuff" for the reward wheel: short retellings, in our own
// words, of strange, gross, morbid or wacky things that really happened (or
// that really circulated, where noted). More can be added without an app
// update through the "Stories" Google Sheet (see rewards-config.js).
//
// Each story has somewhere to read more ("Down the rabbit hole"): wiki is
// the title of a Wikipedia article, and search is a web search, for stories
// Wikipedia has no article on.

export const STORIES = [
  {
    title: 'The poop knife',
    body: 'A Reddit user once described growing up in a home where a special knife lived next to the toilet. Its job: chopping up anything too big to flush. He assumed every household had one. Years later, living with roommates, he asked where they kept theirs. They did not have one. They had questions. The post became one of the most famous confessions on the internet, and "poop knife" has been a meme ever since.',
    search: 'poop knife reddit story',
  },
  {
    title: 'The dancing plague of 1518',
    body: 'In July 1518, a woman in Strasbourg stepped into the street and began to dance. She did not stop for days. Within weeks, dozens of people had joined her. The city’s doctors decided the cure was more dancing, so the authorities hired musicians and built a stage. It did not help. Historians still argue about the cause, from mass stress to tainted grain.',
    wiki: 'Dancing plague of 1518',
  },
  {
    title: 'The Great Emu War',
    body: 'In 1932, Western Australia sent soldiers with machine guns to fight an invasion of about 20,000 emus that were eating farmers’ wheat. The emus scattered whenever the soldiers got close, and the birds kept running even after being hit. After weeks of frustration and a lot of wasted ammunition, the army withdrew. Most people agree the emus won.',
    wiki: 'Emu War',
  },
  {
    title: 'The Boston molasses flood',
    body: 'On a mild January day in 1919, a giant tank of molasses in Boston burst. A wave of syrup several metres high swept through the streets at about 50 kilometres an hour, flattening buildings and trapping people and horses. Twenty-one people died. The clean-up took weeks, and locals said the neighbourhood smelled of molasses on hot days for decades.',
    wiki: 'Great Molasses Flood',
  },
  {
    title: 'The exploding whale',
    body: 'In 1970, a dead sperm whale washed up on a beach in Oregon. The highway department decided to remove it with half a tonne of dynamite, expecting seagulls to clean up the small pieces. Instead, chunks of rotting blubber rained down on the watching crowd, and one large piece flattened a car in the car park. A TV crew filmed the whole thing, and the clip still circulates today.',
    wiki: 'Exploding whale',
  },
  {
    title: 'Deadly green wallpaper',
    body: 'Victorians adored a brilliant green dye called Scheele’s green. It was made with arsenic. It coloured wallpaper, dresses, artificial flowers and even sweets. People living with green wallpaper fell mysteriously ill, and workers who made the dye suffered terribly. A cartoon from 1862 showed a fashionably dressed skeleton, titled "The Arsenic Waltz".',
    wiki: 'Scheele\'s green',
  },
  {
    title: 'The Great Stink',
    body: 'In the hot summer of 1858, the River Thames was so full of sewage that London could barely breathe. Parliament, which sat right beside the river, soaked its curtains in chemicals to cover the smell. MPs finally voted for a proper sewer system, designed by the engineer Joseph Bazalgette, and much of it is still in use today.',
    wiki: 'Great Stink',
  },
  {
    title: 'The woman who gave birth to rabbits',
    body: 'In 1726, an Englishwoman named Mary Toft convinced several doctors that she was giving birth to rabbits. Even a surgeon to the King came to see. Rabbit parts kept appearing, and the story became a national sensation, until a porter admitted he had been sneaking her rabbits. Mary confessed it was a hoax, and the doctors who believed her were mocked for years.',
    wiki: 'Mary Toft',
  },
  {
    title: 'Tarrare, the bottomless eater',
    body: 'Tarrare was an 18th-century Frenchman with an appetite doctors could not explain. Medical accounts describe him eating a basket of apples in one go, live cats, eels swallowed whole, and food meant for fifteen people. The army even tried to use him as a spy, hiding messages in a box he swallowed. Doctors who studied him wrote that he smelled so bad that people could not stand near him.',
    wiki: 'Tarrare',
  },
  {
    title: 'Phineas Gage',
    body: 'In 1848, an American railway foreman named Phineas Gage was tamping explosives when the charge went off early. A metre-long iron rod shot up through his cheek and out of the top of his head. Astonishingly, he survived, and talked to the doctor shortly afterwards. Friends said his personality changed afterwards, and his case became one of the most famous in the history of brain science.',
    wiki: 'Phineas Gage',
  },
  {
    title: 'The Erfurt latrine disaster',
    body: 'In 1184, King Henry VI of Germany gathered nobles for a meeting in a building in Erfurt. The wooden floor gave way, and dozens of nobles fell through into the latrine pit below, where many of them drowned. The king survived by clinging to a window ledge. It is still remembered as one of history’s worst meetings.',
    wiki: 'Erfurt latrine disaster',
  },
  {
    title: 'The laughing epidemic',
    body: 'In 1962, at a girls’ boarding school in what is now Tanzania, a few pupils started laughing and could not stop. The laughter spread to other pupils, then to nearby villages. Attacks could last hours. Schools had to close for months. Doctors found nothing physically wrong; it is usually described as a case of mass psychogenic illness.',
    wiki: 'Tanganyika laughter epidemic',
  },
  {
    title: 'Lord Byron’s pet bear',
    body: 'When the poet Lord Byron went to Cambridge, he discovered that his college did not allow students to keep dogs. The rules, however, said nothing about bears. So he got a tame bear and kept it in his rooms, and reportedly suggested it should apply for a fellowship.',
    search: 'Lord Byron pet bear Cambridge',
  },
  {
    title: 'Dalí’s ocelot',
    body: 'Salvador Dalí had a pet ocelot named Babou, a small wild cat with a leopard-like coat, which he took to restaurants on a leash. When a horrified diner once asked about it, Dalí is said to have explained that it was an ordinary house cat that he had painted to look wild.',
    search: 'Salvador Dalí ocelot Babou',
  },
  {
    title: 'Nicolas Cage’s dinosaur and pyramid',
    body: 'The actor Nicolas Cage once won an auction for a Tyrannosaurus bataar skull, paying about 276,000 dollars. It turned out the skull had been smuggled out of Mongolia, so he handed it back. He has also bought himself a tomb in New Orleans: a white pyramid about three metres tall, with the Latin words for "All from one" on the front.',
    search: 'Nicolas Cage dinosaur skull pyramid tomb',
  },
  {
    title: 'Howard Hughes’ hotel',
    body: 'The billionaire Howard Hughes moved into the penthouse of a Las Vegas hotel in 1966. When the hotel wanted the rooms back for its high-rolling guests, he simply bought the hotel. In his later years he lived in near-total isolation, terrified of germs, and gave staff long written instructions on how to handle objects, including how to open a can of fruit.',
    search: 'Howard Hughes Desert Inn bought hotel',
  },
  {
    title: 'Tapeworm diet pills',
    body: 'Around 1900, advertisements promised effortless weight loss with "sanitized tapeworms". The idea was that a swallowed worm would eat your food for you. Historians are not sure the pills actually contained any tapeworms, which is perhaps the best news in this story. Real tapeworms, for the record, cause much more trouble than slimness.',
    search: 'tapeworm diet pills history',
  },
  {
    title: 'Victorian photos of the dead',
    body: 'Victorians often photographed family members after they died, sometimes the only photo ever taken of them. You may have seen claims online that metal stands propped corpses upright to look alive. Historians say that is mostly a myth: the stands were for living people, who had to hold still for long exposures. Many "dead person standing" photos online are just of living Victorians trying not to blink.',
    wiki: 'Post-mortem photography',
  },
  {
    title: 'Jewellery made of hair',
    body: 'Victorians often wore jewellery made from the hair of loved ones, especially those who had died. Brooches, bracelets and rings were woven from it in intricate patterns. Some people sent hair away to professional hairworkers; magazines also printed patterns so you could weave your own.',
    wiki: 'Hair jewellery',
  },
  {
    title: 'The Toynbee tiles',
    body: 'Since the 1980s, hundreds of strange tiles have appeared embedded in the asphalt of streets in American and South American cities. Most carry versions of the same cryptic message: "Toynbee idea in Movie 2001 resurrect dead on planet Jupiter". Nobody has ever officially confessed to making them, though a documentary pointed to a reclusive man from Philadelphia.',
    wiki: 'Toynbee tiles',
  },
  {
    title: 'The Max Headroom hijacking',
    body: 'On a November night in 1987, two Chicago TV stations had their signals hijacked. A person in a rubber Max Headroom mask appeared on screen, swaying in front of a spinning metal sheet, mumbling and making strange noises. The broadcast lasted about a minute and a half. The FBI investigated, but the people behind it have never been identified.',
    wiki: 'Max Headroom signal hijacking',
  },
  {
    title: 'The whisky war',
    body: 'For decades, Canada and Denmark both claimed a tiny, barren island between Canada and Greenland. Instead of fighting, their soldiers took turns visiting, planting their own flag, and leaving a bottle of booze for the other side: Canadian whisky, Danish schnapps. In 2022 the two countries finally agreed to split the island down the middle.',
    wiki: 'Whisky War',
  },
  {
    title: 'The pure-finders',
    body: 'In Victorian London, one of the worst jobs was "pure-finder": people who collected dog poop from the streets and sold it to tanneries, where it was used to make leather soft. The journalist Henry Mayhew interviewed them for his book "London Labour and the London Poor", and noted that the best "pure" fetched the best price.',
    search: 'Victorian pure finders history',
  },
  {
    title: 'The billionaire who borrowed his son’s blood',
    body: 'The tech millionaire Bryan Johnson spends a fortune trying not to age, sleeping and eating to a strict schedule. In 2023 he revealed he had swapped blood plasma with his teenage son and his father, in the hope of making himself younger. A few months later he announced he had stopped, saying it did not seem to work.',
    search: 'Bryan Johnson son blood plasma',
  },
  {
    title: 'The corpse on trial',
    body: 'In the year 897, Pope Stephen VI had the body of a previous pope, Formosus, dug up, dressed in papal robes and propped on a throne, so it could stand trial. A deacon answered the questions on the corpse’s behalf. Unsurprisingly, the dead pope lost the case. The episode is known as the Cadaver Synod.',
    wiki: 'Cadaver Synod',
  },
  {
    title: 'Pigs on trial',
    body: 'In medieval Europe, animals could be put on trial. In 1386, a pig in Falaise, France, was found guilty of killing a child, and is said to have been dressed in human clothes for its execution in the town square. Other cases put rats, weevils and caterpillars on trial, sometimes with lawyers appointed to defend them.',
    wiki: 'Animal trial',
  },
];
