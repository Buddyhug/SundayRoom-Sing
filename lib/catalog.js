'use strict';

const CATALOG = [
  {
    id: 'dont-stop-believin',
    title: "Don't Stop Believin'",
    artist: 'Journey',
    genre: 'Rock Anthem',
    bpm: 119,
    beatStyle: '80s Synth',
    durationSec: 64,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Medium',
    lines: [
      { time: 2, part: 'A', targetHz: 330, text: 'Midnight train is rolling through the neon city light' },
      { time: 8, part: 'A', targetHz: 370, text: 'Small town dreams are glowing in the cool electric night' },
      { time: 14, part: 'B', targetHz: 392, text: 'Strangers waiting up and down the crowded boulevard' },
      { time: 20, part: 'B', targetHz: 440, text: 'Shadows searching in the dark when chasing hope is hard' },
      { time: 27, part: 'ALL', targetHz: 494, text: 'Hold on tight to that golden feeling in your soul' },
      { time: 34, part: 'ALL', targetHz: 523, text: 'Streetlights shining brighter as the chorus starts to roll' },
      { time: 41, part: 'A', targetHz: 440, text: 'Some will win and some will spin the living room tonight' },
      { time: 48, part: 'B', targetHz: 494, text: 'Raise your mic and sing it out with every ounce of might' },
      { time: 55, part: 'ALL', targetHz: 587, text: 'Never stop believing, hold on to the midnight light!' }
    ]
  },
  {
    id: 'bohemian-rhapsody',
    title: 'Bohemian Rhapsody',
    artist: 'Queen',
    genre: 'Classic Rock Opera',
    bpm: 72,
    beatStyle: '80s Synth',
    durationSec: 68,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Showstopper',
    lines: [
      { time: 2, part: 'ALL', targetHz: 294, text: 'Is this the living room or is this pure stage fantasy?' },
      { time: 9, part: 'A', targetHz: 330, text: 'Caught in a spotlight, no escape from karaoke glee' },
      { time: 16, part: 'B', targetHz: 349, text: 'Open your eyes, look up to the TV screen and see' },
      { time: 23, part: 'A', targetHz: 392, text: 'Easy come, easy go, hit the high note, hit the low' },
      { time: 31, part: 'ALL', targetHz: 440, text: 'Thunderbolts and lightning, crowd is shouting very loud!' },
      { time: 38, part: 'B', targetHz: 523, text: 'Galileo! Galileo! Raise the roof and thrill the crowd!' },
      { time: 46, part: 'A', targetHz: 494, text: 'Headbang on the sofa when the heavy guitars roar' },
      { time: 53, part: 'ALL', targetHz: 587, text: 'Nothing really matters when the room cries out encore!' },
      { time: 60, part: 'ALL', targetHz: 330, text: 'Any way the melody blows...' }
    ]
  },
  {
    id: 'mr-brightside',
    title: 'Mr. Brightside',
    artist: 'The Killers',
    genre: 'Indie Anthem',
    bpm: 148,
    beatStyle: 'Pop',
    durationSec: 60,
    duetFriendly: false,
    bilingual: false,
    difficulty: 'High Energy',
    lines: [
      { time: 2, part: 'ALL', targetHz: 370, text: 'Stepping to the mic and I am feeling pretty fine' },
      { time: 8, part: 'ALL', targetHz: 370, text: 'Gotta gotta be loud because the whole stage is mine' },
      { time: 14, part: 'ALL', targetHz: 415, text: 'Started with a verse, how did it turn into a roar?' },
      { time: 20, part: 'ALL', targetHz: 440, text: 'Now everybody in the room is jumping off the floor' },
      { time: 27, part: 'ALL', targetHz: 494, text: 'Destiny is calling me, open up those golden lungs' },
      { time: 34, part: 'ALL', targetHz: 554, text: 'Spin the beat up faster till the final hook is sung' },
      { time: 41, part: 'ALL', targetHz: 494, text: 'Jealousy, turning voices into champions tonight' },
      { time: 48, part: 'ALL', targetHz: 554, text: 'Singing on the bright side under flashing party light!' }
    ]
  },
  {
    id: 'shallow',
    title: 'Shallow',
    artist: 'Lady Gaga & Bradley Cooper',
    genre: 'Power Duet',
    bpm: 96,
    beatStyle: 'Lo-Fi',
    durationSec: 64,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Vocal Power',
    lines: [
      { time: 2, part: 'A', targetHz: 262, text: 'Tell me something partner, are you ready for the stage?' },
      { time: 9, part: 'A', targetHz: 294, text: 'Or are you looking for a song that breaks out of the cage?' },
      { time: 16, part: 'B', targetHz: 330, text: 'Tell me something singer, do you feel the spotlight glow?' },
      { time: 23, part: 'B', targetHz: 392, text: 'In all the quiet moments we are ready for the show' },
      { time: 31, part: 'ALL', targetHz: 440, text: 'We are diving off the deep end, watch the pitch meter climb' },
      { time: 38, part: 'B', targetHz: 523, text: 'Crash through the ceiling, hold the high note right on time!' },
      { time: 46, part: 'A', targetHz: 494, text: 'Far from the shallow now, our harmonies collide' },
      { time: 54, part: 'ALL', targetHz: 587, text: 'In the golden spotlight, singing side by side!' }
    ]
  },
  {
    id: 'i-want-it-that-way',
    title: 'I Want It That Way',
    artist: 'Backstreet Boys',
    genre: '90s Boyband Pop',
    bpm: 99,
    beatStyle: 'Pop',
    durationSec: 60,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Easy',
    lines: [
      { time: 2, part: 'A', targetHz: 330, text: 'You are the spotlight, the one golden melody' },
      { time: 8, part: 'B', targetHz: 370, text: 'Believe when I sing, every lyric sets us free' },
      { time: 15, part: 'ALL', targetHz: 415, text: 'Tell me why! Every chorus hits just like a spark' },
      { time: 22, part: 'ALL', targetHz: 440, text: 'Tell me why! Every harmony lights up the dark' },
      { time: 29, part: 'A', targetHz: 494, text: 'Tell me why I never want to hear the music fade' },
      { time: 36, part: 'B', targetHz: 440, text: 'This living room tour is the finest ever made' },
      { time: 43, part: 'ALL', targetHz: 494, text: 'Hands in the air, choir swell up to the sky' },
      { time: 50, part: 'ALL', targetHz: 554, text: 'Cause we want our karaoke night that way!' }
    ]
  },
  {
    id: 'despacito',
    title: 'Despacito',
    artist: 'Luis Fonsi ft. Daddy Yankee',
    genre: 'Latin Pop',
    bpm: 89,
    beatStyle: 'Pop',
    durationSec: 64,
    duetFriendly: true,
    bilingual: true,
    language: 'Spanish',
    difficulty: 'Rhythmic',
    lines: [
      {
        time: 2, part: 'A', targetHz: 370,
        text: 'Sí, sabes que ya llevo un rato mirándote',
        phonetic: 'See, sah-behs keh yah yeh-boh oon rah-toh mee-rahn-doh-teh',
        translation: 'Yes, you know I have been watching the stage for a while'
      },
      {
        time: 9, part: 'A', targetHz: 392,
        text: 'Tengo que cantar contigo esta noche aquí',
        phonetic: 'Tehn-goh keh kahn-tahr kohn-tee-goh ehs-tah noh-cheh ah-kee',
        translation: 'I have to sing with you right here tonight'
      },
      {
        time: 16, part: 'B', targetHz: 440,
        text: 'Tu ritmo es el imán y la sala va a brillar',
        phonetic: 'Too reet-moh ehs ehl ee-mahn ee lah sah-lah bah ah bree-yahr',
        translation: 'Your rhythm is the magnet and the room is going to shine'
      },
      {
        time: 23, part: 'ALL', targetHz: 494,
        text: 'Des-pa-ci-to, vamos a cantar bajo la luz dorada',
        phonetic: 'Dehs-pah-see-toh, bah-mohs ah kahn-tahr bah-hoh lah loos doh-rah-dah',
        translation: 'Slowly, let us sing beneath the golden light'
      },
      {
        time: 31, part: 'ALL', targetHz: 440,
        text: 'Sube la música que la fiesta apenas va empezando',
        phonetic: 'Soo-beh lah moo-see-kah keh lah fyehs-tah ah-peh-nahs bah ehm-peh-sahn-doh',
        translation: 'Turn up the music because the party is just getting started'
      },
      {
        time: 39, part: 'B', targetHz: 494,
        text: 'Pasito a pasito, suave suavecito, con palmas y tambor',
        phonetic: 'Pah-see-toh ah pah-see-toh, swah-beh swah-beh-see-toh, kohn pahl-mahs ee tahm-bohr',
        translation: 'Step by step, nice and smooth, with claps and rhythm pads'
      },
      {
        time: 47, part: 'A', targetHz: 523,
        text: 'Que todo el salón repita el coro con mucho sabor',
        phonetic: 'Keh toh-doh ehl sah-lohn reh-pee-tah ehl koh-roh kohn moo-choh sah-bohr',
        translation: 'Let the whole living room repeat the chorus with full flavor'
      },
      {
        time: 55, part: 'ALL', targetHz: 494,
        text: '¡Despacito, hasta que pidan otra canción!',
        phonetic: 'Dehs-pah-see-toh, ahs-tah keh pee-dahn oh-trah kahn-syohn!',
        translation: 'Slowly, until they shout for an encore song!'
      }
    ]
  },
  {
    id: 'gangnam-style',
    title: 'Gangnam Style (강남스타일)',
    artist: 'PSY',
    genre: 'K-Pop Party',
    bpm: 132,
    beatStyle: 'Pop',
    durationSec: 60,
    duetFriendly: true,
    bilingual: true,
    language: 'Korean',
    difficulty: 'Party Starter',
    lines: [
      {
        time: 2, part: 'ALL', targetHz: 392,
        text: '오빤 강남 스타일! 거실 무대 시작해!',
        phonetic: 'Op-pan Gang-nam Seu-ta-il! Geo-sil mu-dae si-jak-hae!',
        translation: 'Oppa is Gangnam Style! Start the living room stage!'
      },
      {
        time: 9, part: 'A', targetHz: 415,
        text: '낮에는 따사로운 노래 부르는 주인공',
        phonetic: 'Na-je-neun tta-sa-ro-un no-rae bu-reu-neun ju-in-gong',
        translation: 'A warm-hearted headliner singing sweet melodies by day'
      },
      {
        time: 16, part: 'B', targetHz: 440,
        text: '밤이 오면 심장이 뜨거워지는 파티 타임',
        phonetic: 'Ba-mi o-myeon sim-jang-i tteu-geo-wo-ji-neun pa-ti ta-im',
        translation: 'When night falls, party time turns up the heartbeat'
      },
      {
        time: 23, part: 'ALL', targetHz: 494,
        text: '아름다워 사랑스러워 그래 너, 바로 마이크 잡아!',
        phonetic: 'A-reum-da-wo sa-rang-seu-reo-wo geu-rae neo, ba-ro ma-i-keu ja-ba!',
        translation: 'Awesome and electric—yes you, grab the microphone right now!'
      },
      {
        time: 31, part: 'ALL', targetHz: 523,
        text: '지금부터 갈 데까지 가볼까! 다 같이 점프!',
        phonetic: 'Ji-geum-bu-teo gal de-kka-ji ga-bol-kka! Da ga-chi jeom-peu!',
        translation: 'Shall we take it all the way from here? Everybody jump!'
      },
      {
        time: 39, part: 'ALL', targetHz: 494,
        text: '오빤 강남 스타일! 에-에-에-에-에!',
        phonetic: 'Op-pan Gang-nam Seu-ta-il! Eh-eh-eh-eh-eh!',
        translation: 'Oppa is Gangnam Style! Hey-hey-hey-hey!'
      },
      {
        time: 47, part: 'A', targetHz: 554,
        text: '뛰는 놈 그 위에 나는 놈, 우리 모두 스타!',
        phonetic: 'Ttwi-neun nom geu wi-e na-neun nom, u-ri mo-du seu-ta!',
        translation: 'Above the crowd we soar, every singer here is a star!'
      },
      {
        time: 53, part: 'ALL', targetHz: 587,
        text: '오-오-오-오 오빤 강남 스타일!',
        phonetic: 'Oh-oh-oh-oh Op-pan Gang-nam Seu-ta-il!',
        translation: 'Oh-oh-oh-oh Oppa is Gangnam Style!'
      }
    ]
  },
  {
    id: 'sweet-caroline',
    title: 'Sweet Caroline',
    artist: 'Neil Diamond',
    genre: 'Crowd Singalong',
    bpm: 126,
    beatStyle: 'Pop',
    durationSec: 58,
    duetFriendly: false,
    bilingual: false,
    difficulty: 'Easy',
    lines: [
      { time: 2, part: 'ALL', targetHz: 330, text: 'Where it began, nobody knew the night would shine so bright' },
      { time: 9, part: 'ALL', targetHz: 370, text: 'Then came the chorus and the whole room caught the light' },
      { time: 16, part: 'ALL', targetHz: 415, text: 'Hands, clapping hands, reaching out to everyone in here' },
      { time: 23, part: 'ALL', targetHz: 494, text: 'Sweet Caroline! [CROWD: BAH! BAH! BAH!]' },
      { time: 30, part: 'ALL', targetHz: 440, text: 'Good times never seemed so good! [CROWD: SO GOOD! SO GOOD!]' },
      { time: 38, part: 'ALL', targetHz: 494, text: 'We have been inclined to believe this party never ends' },
      { time: 45, part: 'ALL', targetHz: 523, text: 'Sweet Caroline! Sing it louder with your friends!' },
      { time: 52, part: 'ALL', targetHz: 440, text: 'Good times never seemed so golden good!' }
    ]
  },
  {
    id: 'livin-on-a-prayer',
    title: "Livin' on a Prayer",
    artist: 'Bon Jovi',
    genre: '80s Arena Rock',
    bpm: 123,
    beatStyle: '80s Synth',
    durationSec: 62,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'High Note',
    lines: [
      { time: 2, part: 'A', targetHz: 330, text: 'Once upon a Friday night we plugged the speakers in' },
      { time: 9, part: 'B', targetHz: 370, text: 'Turned the stadium reverb up and let the show begin' },
      { time: 16, part: 'A', targetHz: 415, text: 'We gotta hold on to the rhythm we have got' },
      { time: 23, part: 'B', targetHz: 440, text: 'It does not make a difference if we hit the note or not!' },
      { time: 30, part: 'ALL', targetHz: 523, text: 'Whoa-oh, we are halfway there! Whoa-oh, singing in the air!' },
      { time: 38, part: 'ALL', targetHz: 587, text: 'Take my mic, we will make it I swear — key change up high!' },
      { time: 46, part: 'ALL', targetHz: 622, text: 'Whoa-oh! Living room arena lighting up the sky!' },
      { time: 54, part: 'ALL', targetHz: 659, text: 'Hold that golden high note till the confetti flies!' }
    ]
  },
  {
    id: 'dancing-queen',
    title: 'Dancing Queen',
    artist: 'ABBA',
    genre: 'Disco Pop',
    bpm: 101,
    beatStyle: '80s Synth',
    durationSec: 60,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Medium',
    lines: [
      { time: 2, part: 'ALL', targetHz: 440, text: 'You can dance, you can jive, having the time of your life!' },
      { time: 9, part: 'A', targetHz: 494, text: 'Ooh, see the mirror ball spin, watch the disco groove begin' },
      { time: 16, part: 'B', targetHz: 415, text: 'Friday night and the lights are low, looking for a place to glow' },
      { time: 23, part: 'A', targetHz: 440, text: 'Where they play the golden songs, getting in the swing all night' },
      { time: 30, part: 'ALL', targetHz: 523, text: 'You are the Dancing Queen, bright and shining on the screen!' },
      { time: 38, part: 'ALL', targetHz: 494, text: 'Feel the beat from the tambourine, oh yeah!' },
      { time: 46, part: 'B', targetHz: 440, text: 'You can sing, you can shine, every chorus feels divine' },
      { time: 53, part: 'ALL', targetHz: 554, text: 'Digging the Dancing Queen tonight!' }
    ]
  },
  {
    id: 'uptown-funk',
    title: 'Uptown Funk',
    artist: 'Mark Ronson ft. Bruno Mars',
    genre: 'Funk Pop',
    bpm: 115,
    beatStyle: 'Pop',
    durationSec: 60,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Groovy',
    lines: [
      { time: 2, part: 'A', targetHz: 294, text: 'This hit, that gold mic, pure living room groove tonight' },
      { time: 8, part: 'B', targetHz: 330, text: 'Got the bassline thumping and the crowd is feeling right' },
      { time: 15, part: 'A', targetHz: 392, text: 'I am too hot! (Hot!) Call the hype crew and the brass' },
      { time: 22, part: 'B', targetHz: 440, text: 'Say my name, you know who I am, top of the karaoke class' },
      { time: 29, part: 'ALL', targetHz: 494, text: 'Girls and guys hit your hallelujah — Uptown funk you up!' },
      { time: 37, part: 'ALL', targetHz: 523, text: 'Saturday night and we are in the spot, do not believe me just watch!' },
      { time: 45, part: 'ALL', targetHz: 440, text: 'Stop! Wait a minute! Drop the cowbell, put some groove in it!' },
      { time: 52, part: 'ALL', targetHz: 523, text: 'Uptown funk you up — living room legends!' }
    ]
  },
  {
    id: 'party-in-the-usa',
    title: 'Party in the U.S.A.',
    artist: 'Miley Cyrus',
    genre: 'Pop Singalong',
    bpm: 96,
    beatStyle: 'Lo-Fi',
    durationSec: 58,
    duetFriendly: false,
    bilingual: false,
    difficulty: 'Easy',
    lines: [
      { time: 2, part: 'ALL', targetHz: 370, text: 'Stepped into the room with a song and a golden dream' },
      { time: 9, part: 'ALL', targetHz: 415, text: 'Scanned the QR code glowing bright up on the TV screen' },
      { time: 16, part: 'ALL', targetHz: 440, text: 'My tummy is turning and the beat begins to play' },
      { time: 23, part: 'ALL', targetHz: 494, text: 'That is when the host turns up the crowd and then I say' },
      { time: 30, part: 'ALL', targetHz: 554, text: 'So I put my hands up, they are playing my song tonight!' },
      { time: 38, part: 'ALL', targetHz: 494, text: 'Nodding my head like yeah, moving my hips like yeah!' },
      { time: 45, part: 'ALL', targetHz: 554, text: 'Got my hands up, everybody sing along today' },
      { time: 51, part: 'ALL', targetHz: 587, text: 'Yeah, it is a party in the living room tonight!' }
    ]
  },
  {
    id: 'friends-in-low-places',
    title: 'Friends in Low Places',
    artist: 'Garth Brooks',
    genre: 'Country Singalong',
    bpm: 106,
    beatStyle: 'Lo-Fi',
    durationSec: 60,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Crowd Classic',
    lines: [
      { time: 2, part: 'A', targetHz: 294, text: 'Blame it all on my roots, I walked into the room tonight' },
      { time: 9, part: 'B', targetHz: 330, text: 'Grabbed the golden mic and stepped right underneath the light' },
      { time: 16, part: 'A', targetHz: 370, text: 'Well I saw the surprise and the cheers on every face' },
      { time: 23, part: 'ALL', targetHz: 440, text: 'Cause I have got friends in loud places where the chorus rings!' },
      { time: 31, part: 'ALL', targetHz: 494, text: 'Raise your glass and sway along as everybody sings!' },
      { time: 39, part: 'B', targetHz: 440, text: 'Oh I will be okay, just turn the reverb up real high' },
      { time: 47, part: 'ALL', targetHz: 494, text: 'Got friends in loud places lighting up the Friday sky!' }
    ]
  },
  {
    id: 'i-will-survive',
    title: 'I Will Survive',
    artist: 'Gloria Gaynor',
    genre: 'Disco Power',
    bpm: 117,
    beatStyle: '80s Synth',
    durationSec: 62,
    duetFriendly: false,
    bilingual: false,
    difficulty: 'Diva Belter',
    lines: [
      { time: 2, part: 'ALL', targetHz: 330, text: 'At first I was afraid, I was petrified to sing' },
      { time: 9, part: 'ALL', targetHz: 392, text: 'Kept thinking I could never hit the high notes in this thing' },
      { time: 16, part: 'ALL', targetHz: 440, text: 'Then I spent one chorus warming up my vocal chords' },
      { time: 23, part: 'ALL', targetHz: 494, text: 'And I grew strong, and I learned how to own the stage!' },
      { time: 31, part: 'ALL', targetHz: 523, text: 'Go on now go! Walk out the door — turn up the disco floor!' },
      { time: 39, part: 'ALL', targetHz: 587, text: 'Oh no, not I — I will survive this high note tonight!' },
      { time: 47, part: 'ALL', targetHz: 523, text: 'As long as we have got the rhythm we will shine so bright!' },
      { time: 54, part: 'ALL', targetHz: 587, text: 'I will survive! Hey, hey! Encore!' }
    ]
  },
  {
    id: 'wonderwall',
    title: 'Wonderwall',
    artist: 'Oasis',
    genre: '90s Britpop',
    bpm: 87,
    beatStyle: 'Lo-Fi',
    durationSec: 58,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Easy',
    lines: [
      { time: 2, part: 'A', targetHz: 330, text: 'Today is gonna be the day that we sing it back to you' },
      { time: 9, part: 'B', targetHz: 370, text: 'By now you should have somehow heard this golden living room crew' },
      { time: 16, part: 'A', targetHz: 392, text: 'I do not believe that anybody feels the groove the way we do' },
      { time: 24, part: 'ALL', targetHz: 440, text: 'And all the roads we have to walk are winding to the stage' },
      { time: 32, part: 'ALL', targetHz: 494, text: 'Because maybe — you are gonna be the one that saves the night!' },
      { time: 41, part: 'ALL', targetHz: 523, text: 'And after all, you are my karaoke Wonderwall!' },
      { time: 50, part: 'ALL', targetHz: 440, text: 'Sing it out together, you are our Wonderwall!' }
    ]
  },
  {
    id: 'shake-it-off',
    title: 'Shake It Off',
    artist: 'Taylor Swift',
    genre: 'Upbeat Pop',
    bpm: 160,
    beatStyle: 'Pop',
    durationSec: 58,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'High Energy',
    lines: [
      { time: 2, part: 'A', targetHz: 392, text: 'I stay out too late, got too many songs in my queue' },
      { time: 8, part: 'B', targetHz: 440, text: 'That is what the crowd says, mm-mm, watch what we can do!' },
      { time: 15, part: 'A', targetHz: 494, text: 'Cruising on the beat, cannot stop, will not stop moving' },
      { time: 22, part: 'ALL', targetHz: 523, text: 'Cause the singers gonna sing, sing, sing, sing, sing!' },
      { time: 29, part: 'ALL', targetHz: 587, text: 'And the sabotages gonna drop — baby just shake it off!' },
      { time: 37, part: 'B', targetHz: 494, text: 'Shake it off! Woo-hoo! Clap those phone pads on the beat!' },
      { time: 45, part: 'ALL', targetHz: 587, text: 'I shake it off, I shake it off — everybody on your feet!' }
    ]
  },
  {
    id: 'no-scrubs',
    title: 'No Scrubs',
    artist: 'TLC',
    genre: '90s R&B Groove',
    bpm: 93,
    beatStyle: 'Lo-Fi',
    durationSec: 58,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Smooth',
    lines: [
      { time: 2, part: 'A', targetHz: 330, text: 'A smooth groove drops and everybody knows the 90s hook' },
      { time: 9, part: 'B', targetHz: 370, text: 'Hanging on the sofa giving every singer that hype look' },
      { time: 16, part: 'A', targetHz: 415, text: 'If you will not step up to the mic and bring your golden flow' },
      { time: 24, part: 'ALL', targetHz: 440, text: 'No, we do not want no shy crowd — sing it loud and proud!' },
      { time: 32, part: 'B', targetHz: 494, text: 'Hanging out the passenger side of your best friend’s ride' },
      { time: 40, part: 'ALL', targetHz: 523, text: 'Trying to holler at the chorus — turn the spotlight wide!' },
      { time: 49, part: 'ALL', targetHz: 440, text: 'Smooth 90s harmonies all living room long!' }
    ]
  },
  {
    id: 'la-bamba',
    title: 'La Bamba',
    artist: 'Ritchie Valens',
    genre: 'Classic Latin Rock',
    bpm: 149,
    beatStyle: 'Pop',
    durationSec: 56,
    duetFriendly: true,
    bilingual: true,
    language: 'Spanish',
    difficulty: 'Party Classic',
    lines: [
      {
        time: 2, part: 'ALL', targetHz: 392,
        text: 'Para bailar La Bamba se necesita una poca de gracia',
        phonetic: 'Pah-rah bye-lahr Lah Bahm-bah seh neh-seh-see-tah oo-nah poh-kah deh grah-syah',
        translation: 'To dance La Bamba you need a little bit of grace'
      },
      {
        time: 10, part: 'A', targetHz: 440,
        text: 'Una poca de gracia para mí, para ti, ¡ay arriba y arriba!',
        phonetic: 'Oo-nah poh-kah deh grah-syah pah-rah mee, pah-rah tee, eye ah-ree-bah ee ah-ree-bah!',
        translation: 'A little bit of grace for me, for you — up and higher!'
      },
      {
        time: 18, part: 'B', targetHz: 494,
        text: 'Y arriba y arriba, por ti seré, por ti seré, por ti seré',
        phonetic: 'Ee ah-ree-bah ee ah-ree-bah, pohr tee seh-reh, pohr tee seh-reh, pohr tee seh-reh',
        translation: 'Up and higher, for you I will sing, for you I will be!'
      },
      {
        time: 26, part: 'ALL', targetHz: 523,
        text: '¡Bamba, Bamba! ¡Bamba, Bamba! ¡Canta toda la sala!',
        phonetic: 'Bahm-bah, Bahm-bah! Bahm-bah, Bahm-bah! Kahn-tah toh-dah lah sah-lah!',
        translation: 'Bamba, Bamba! Sing it out across the entire living room!'
      },
      {
        time: 35, part: 'A', targetHz: 440,
        text: 'Yo no soy marinero, soy capitán, soy capitán, soy capitán',
        phonetic: 'Yoh noh soy mah-ree-neh-roh, soy kah-pee-tahn, soy kah-pee-tahn',
        translation: 'I am not a sailor, I am the captain of the stage!'
      },
      {
        time: 45, part: 'ALL', targetHz: 523,
        text: '¡Para bailar La Bamba — arriba y arriba otra vez!',
        phonetic: 'Pah-rah bye-lahr Lah Bahm-bah — ah-ree-bah ee ah-ree-bah oh-trah behs!',
        translation: 'To dance La Bamba — take it higher one more time!'
      }
    ]
  },
  {
    id: 'take-me-home-country-roads',
    title: 'Take Me Home, Country Roads',
    artist: 'John Denver',
    genre: 'Acoustic Singalong',
    bpm: 82,
    beatStyle: 'Lo-Fi',
    durationSec: 60,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Easy',
    lines: [
      { time: 2, part: 'A', targetHz: 330, text: 'Almost heaven, living room glow on a starry night' },
      { time: 9, part: 'B', targetHz: 370, text: 'Warm golden harmonies shining down so soft and bright' },
      { time: 17, part: 'A', targetHz: 415, text: 'Life is golden there, louder than the radio breeze' },
      { time: 25, part: 'ALL', targetHz: 494, text: 'Country roads, take me home — to the stage where we belong!' },
      { time: 34, part: 'ALL', targetHz: 554, text: 'West Virginia, mountain mama — everybody sing along!' },
      { time: 43, part: 'ALL', targetHz: 494, text: 'All my memories gather round the chorus tonight' },
      { time: 51, part: 'ALL', targetHz: 440, text: 'Take me home, country roads, shining golden and bright!' }
    ]
  },
  {
    id: 'september',
    title: 'September',
    artist: 'Earth, Wind & Fire',
    genre: 'Funk Disco Party',
    bpm: 126,
    beatStyle: 'Pop',
    durationSec: 58,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Party Starter',
    lines: [
      { time: 2, part: 'A', targetHz: 370, text: 'Do you remember the twenty-first night of September?' },
      { time: 9, part: 'B', targetHz: 415, text: 'Dancing in the golden spotlight while we chased the clouds away' },
      { time: 16, part: 'A', targetHz: 440, text: 'Our voices were ringing in the key that our souls were singing' },
      { time: 24, part: 'ALL', targetHz: 523, text: 'Ba-de-ya! Say do you remember! Ba-de-ya! Dancing tonight!' },
      { time: 32, part: 'ALL', targetHz: 587, text: 'Ba-de-ya! Never was a cloudy day in this karaoke room!' },
      { time: 41, part: 'B', targetHz: 494, text: 'Bell was ringing, crowd was clapping on the tambourine' },
      { time: 49, part: 'ALL', targetHz: 587, text: 'Ba-de-ya! Golden living room groove — September forever!' }
    ]
  },
  {
    id: 'silent-night',
    title: "Silent Night",
    artist: "Traditional (public domain)",
    genre: 'Christmas Carol',
    bpm: 72,
    beatStyle: 'Pop',
    durationSec: 60,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Easy',
    lines: [
      { time: 2, part: 'A', targetHz: 330, text: "Silent night, holy night" },
      { time: 9, part: 'A', targetHz: 392, text: "All is calm, all is bright" },
      { time: 16, part: 'B', targetHz: 440, text: "Round yon virgin mother and child" },
      { time: 24, part: 'B', targetHz: 392, text: "Holy infant so tender and mild" },
      { time: 32, part: 'ALL', targetHz: 587, text: "Sleep in heavenly peace" },
      { time: 42, part: 'ALL', targetHz: 494, text: "Sleep in heavenly peace" }
    ]
  },
  {
    id: 'jingle-bells',
    title: "Jingle Bells",
    artist: "Traditional (public domain)",
    genre: 'Christmas Carol',
    bpm: 120,
    beatStyle: 'Pop',
    durationSec: 56,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Easy',
    lines: [
      { time: 2, part: 'A', targetHz: 330, text: "Dashing through the snow in a one-horse open sleigh" },
      { time: 9, part: 'A', targetHz: 392, text: "O'er the fields we go, laughing all the way" },
      { time: 16, part: 'B', targetHz: 440, text: "Bells on bobtail ring, making spirits bright" },
      { time: 23, part: 'B', targetHz: 392, text: "What fun it is to ride and sing a sleighing song tonight" },
      { time: 31, part: 'ALL', targetHz: 523, text: "Jingle bells, jingle bells, jingle all the way" },
      { time: 39, part: 'ALL', targetHz: 587, text: "Oh, what fun it is to ride in a one-horse open sleigh" }
    ]
  },
  {
    id: 'joy-to-the-world',
    title: "Joy to the World",
    artist: "Traditional (public domain)",
    genre: 'Christmas Carol',
    bpm: 100,
    beatStyle: 'Pop',
    durationSec: 52,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Easy',
    lines: [
      { time: 2, part: 'ALL', targetHz: 523, text: "Joy to the world, the Lord is come" },
      { time: 9, part: 'ALL', targetHz: 440, text: "Let earth receive her King" },
      { time: 16, part: 'A', targetHz: 392, text: "Let every heart prepare Him room" },
      { time: 23, part: 'B', targetHz: 392, text: "And heaven and nature sing" },
      { time: 31, part: 'ALL', targetHz: 523, text: "And heaven and nature sing" },
      { time: 39, part: 'ALL', targetHz: 587, text: "And heaven, and heaven and nature sing" }
    ]
  },
  {
    id: 'deck-the-halls',
    title: "Deck the Halls",
    artist: "Traditional (public domain)",
    genre: 'Christmas Carol',
    bpm: 108,
    beatStyle: 'Pop',
    durationSec: 52,
    duetFriendly: true,
    bilingual: false,
    difficulty: 'Easy',
    lines: [
      { time: 2, part: 'A', targetHz: 392, text: "Deck the halls with boughs of holly, fa la la la la, la la la la" },
      { time: 10, part: 'B', targetHz: 392, text: "'Tis the season to be jolly, fa la la la la, la la la la" },
      { time: 18, part: 'A', targetHz: 440, text: "Don we now our gay apparel, fa la la, la la la, la la la" },
      { time: 26, part: 'B', targetHz: 392, text: "Troll the ancient Yuletide carol, fa la la la la, la la la la" },
      { time: 36, part: 'ALL', targetHz: 523, text: "Fa la la la la, la la la la, Merry Christmas to you all" }
    ]
  }
];

module.exports = { CATALOG };
