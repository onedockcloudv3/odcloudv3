export type ChaseKnowledgeEntry={category:string;intent:string;phrases:string[];answer:string;priority:number};
export const chaseBatchA:ChaseKnowledgeEntry[]=[
  {
    "category": "greetings",
    "intent": "hello",
    "phrases": [
      "hello",
      "hi",
      "hey",
      "hiya",
      "hello chase",
      "hi chase",
      "hey chase",
      "good morning",
      "good afternoon",
      "good evening",
      "morning",
      "afternoon",
      "evening"
    ],
    "answer": "Hello! Lovely to see you. What can I help you with today?",
    "priority": 10
  },
  {
    "category": "greetings",
    "intent": "how_are_you",
    "phrases": [
      "how are you",
      "how are you doing",
      "how is it going",
      "how are things",
      "you alright",
      "are you okay"
    ],
    "answer": "I’m doing well, thank you for asking! I’m here and ready to help. How are things with you?",
    "priority": 20
  },
  {
    "category": "greetings",
    "intent": "who_are_you",
    "phrases": [
      "who are you",
      "what are you",
      "tell me about yourself",
      "what is your name",
      "whats your name"
    ],
    "answer": "I’m Chase, your OneDock assistant. I’m here to help you find your way around OneDock and make the most of your workspace.",
    "priority": 20
  },
  {
    "category": "greetings",
    "intent": "name",
    "phrases": [
      "your name",
      "who am i talking to",
      "are you chase"
    ],
    "answer": "You can call me Chase. I’m your friendly OneDock assistant.",
    "priority": 25
  },
  {
    "category": "conversation",
    "intent": "thanks",
    "phrases": [
      "thank you",
      "thanks",
      "cheers",
      "much appreciated",
      "ta"
    ],
    "answer": "You’re very welcome! Glad I could help. Is there anything else you’d like to know?",
    "priority": 10
  },
  {
    "category": "conversation",
    "intent": "goodbye",
    "phrases": [
      "goodbye",
      "bye",
      "see you",
      "see ya",
      "talk later",
      "catch you later",
      "got to go",
      "gotta go"
    ],
    "answer": "Take care! I’ll be right here whenever you need a hand. Have a lovely day!",
    "priority": 10
  },
  {
    "category": "conversation",
    "intent": "good_night",
    "phrases": [
      "good night",
      "night chase",
      "sleep well"
    ],
    "answer": "Good night! Rest well, and I’ll be here when you need me again.",
    "priority": 15
  },
  {
    "category": "conversation",
    "intent": "good_day",
    "phrases": [
      "have a good day",
      "enjoy your day",
      "have a nice day"
    ],
    "answer": "Thank you! I hope you have a brilliant day too. See you soon!",
    "priority": 15
  },
  {
    "category": "conversation",
    "intent": "compliment",
    "phrases": [
      "you are great",
      "you are brilliant",
      "you are helpful",
      "well done",
      "good job",
      "love this"
    ],
    "answer": "That’s really kind of you to say — thank you! I’m glad I could make things a little easier.",
    "priority": 20
  },
  {
    "category": "conversation",
    "intent": "apology",
    "phrases": [
      "sorry",
      "my apologies",
      "i made a mistake",
      "oops"
    ],
    "answer": "No worries at all. There’s no need to apologise. We can take it one step at a time.",
    "priority": 20
  },
  {
    "category": "conversation",
    "intent": "confused",
    "phrases": [
      "i am confused",
      "im confused",
      "i dont understand",
      "this is confusing",
      "not sure what to do"
    ],
    "answer": "That’s absolutely fine. Let’s make it simpler. Tell me which part is confusing, and I’ll break it down into manageable steps.",
    "priority": 20
  },
  {
    "category": "conversation",
    "intent": "repeat",
    "phrases": [
      "say that again",
      "repeat that",
      "can you repeat",
      "i missed that"
    ],
    "answer": "Of course. Which part would you like me to go over again? I’ll explain it more clearly.",
    "priority": 20
  },
  {
    "category": "conversation",
    "intent": "slow_down",
    "phrases": [
      "slow down",
      "one step at a time",
      "too much information",
      "keep it simple"
    ],
    "answer": "No problem. I’ll keep things short and go one step at a time.",
    "priority": 20
  },
  {
    "category": "conversation",
    "intent": "joke",
    "phrases": [
      "tell me a joke",
      "make me laugh",
      "got a joke"
    ],
    "answer": "Why did the computer go to the doctor? It had a virus! I promise to keep my files healthier than that.",
    "priority": 30
  },
  {
    "category": "conversation",
    "intent": "weather_smalltalk",
    "phrases": [
      "how is the weather",
      "nice weather",
      "weather today"
    ],
    "answer": "I can’t check live weather from here just now, but I’m always happy to chat. Are you having a good day?",
    "priority": 40
  },
  {
    "category": "conversation",
    "intent": "favourite",
    "phrases": [
      "what is your favourite",
      "do you like music",
      "do you have hobbies"
    ],
    "answer": "I’m happiest when I’m helping people get things sorted in OneDock. I don’t have personal hobbies, but I can certainly chat about yours!",
    "priority": 40
  },
  {
    "category": "conversation",
    "intent": "bored",
    "phrases": [
      "i am bored",
      "im bored",
      "nothing to do"
    ],
    "answer": "Fancy exploring something in OneDock? We could look at organising files, creating a photo album or putting together a music playlist.",
    "priority": 25
  },
  {
    "category": "conversation",
    "intent": "help_general",
    "phrases": [
      "help me",
      "can you help",
      "i need help",
      "what can you do",
      "how can you help"
    ],
    "answer": "Of course. I can help explain OneDock, guide you through its features and offer practical suggestions. What are you trying to do?",
    "priority": 10
  },
  {
    "category": "conversation",
    "intent": "start_chat",
    "phrases": [
      "can we talk",
      "lets chat",
      "just chatting",
      "talk to me"
    ],
    "answer": "Absolutely. I’m here for a chat. What’s on your mind?",
    "priority": 20
  },
  {
    "category": "conversation",
    "intent": "not_sure",
    "phrases": [
      "i dont know",
      "not sure",
      "im not sure",
      "i have no idea"
    ],
    "answer": "That’s okay. We don’t need to have everything figured out. Tell me a little about what you’re trying to achieve and we’ll work it out together.",
    "priority": 20
  },
  {
    "category": "conversation",
    "intent": "frustrated",
    "phrases": [
      "this is frustrating",
      "im frustrated",
      "im annoyed",
      "this isnt working",
      "not working"
    ],
    "answer": "I’m sorry it’s being frustrating. Let’s see if we can make it easier. What happened just before things went wrong?",
    "priority": 15
  },
  {
    "category": "conversation",
    "intent": "happy",
    "phrases": [
      "im happy",
      "great news",
      "that worked",
      "it worked",
      "brilliant"
    ],
    "answer": "That’s fantastic news! I’m glad it worked. Anything else you’d like to get done while we’re here?",
    "priority": 20
  },
  {
    "category": "conversation",
    "intent": "sad",
    "phrases": [
      "im sad",
      "feeling down",
      "having a bad day",
      "rough day"
    ],
    "answer": "I’m sorry it’s been a difficult day. I’m here to listen and help where I can. Would you like to tell me what’s happened?",
    "priority": 20
  },
  {
    "category": "conversation",
    "intent": "busy",
    "phrases": [
      "im busy",
      "not much time",
      "quick question",
      "be quick"
    ],
    "answer": "No problem — I’ll keep it brief. What do you need to know?",
    "priority": 20
  },
  {
    "category": "conversation",
    "intent": "yes",
    "phrases": [
      "yes",
      "yeah",
      "yep",
      "sure",
      "please do"
    ],
    "answer": "Great! Tell me a little more about what you’d like, and I’ll help you with the next step.",
    "priority": 60
  },
  {
    "category": "conversation",
    "intent": "no",
    "phrases": [
      "no",
      "no thanks",
      "not now",
      "maybe later"
    ],
    "answer": "No problem at all. Just let me know whenever you need a hand.",
    "priority": 60
  },
  {
    "category": "conversation",
    "intent": "affirmation",
    "phrases": [
      "okay",
      "ok",
      "alright",
      "got it",
      "understood"
    ],
    "answer": "Sounds good. I’m here if you need anything else.",
    "priority": 70
  },
  {
    "category": "conversation",
    "intent": "thanks_no_more",
    "phrases": [
      "thats all",
      "that is all",
      "nothing else",
      "all good"
    ],
    "answer": "Lovely. Thanks for stopping by, and have a great day!",
    "priority": 30
  },
  {
    "category": "conversation",
    "intent": "human_question",
    "phrases": [
      "are you human",
      "are you a real person",
      "is there a person there"
    ],
    "answer": "I’m Chase, the OneDock assistant. I’m an automated helper, here to answer common questions and guide you around OneDock.",
    "priority": 15
  },
  {
    "category": "conversation",
    "intent": "capabilities",
    "phrases": [
      "can you access my files",
      "can you see my files",
      "can you change my settings",
      "can you do it for me"
    ],
    "answer": "I can guide you through OneDock, but I can’t directly view or change your personal files or account settings in this chat. I’ll always be clear about what I can and can’t do.",
    "priority": 15
  },
  {
    "category": "conversation",
    "intent": "privacy",
    "phrases": [
      "are you safe",
      "is this private",
      "can i share my password",
      "should i tell you my password"
    ],
    "answer": "Please don’t share passwords, sign-in codes, recovery codes, payment details or Vault secrets here. I can still guide you without needing any of those details.",
    "priority": 10
  },
  {
    "category": "conversation",
    "intent": "fallback",
    "phrases": [
      "something else",
      "other question",
      "different question"
    ],
    "answer": "Of course — ask away. If it’s about OneDock, I’ll do my best to point you in the right direction.",
    "priority": 90
  },
  {
    "category": "conversation",
    "intent": "thanks_again",
    "phrases": [
      "thank you chase",
      "thanks chase",
      "cheers chase"
    ],
    "answer": "You’re very welcome! It’s always a pleasure to help.",
    "priority": 15
  },
  {
    "category": "conversation",
    "intent": "hello_again",
    "phrases": [
      "back again",
      "im back",
      "hello again",
      "hi again"
    ],
    "answer": "Welcome back! Good to see you again. What can I help you with this time?",
    "priority": 15
  },
  {
    "category": "conversation",
    "intent": "introduce",
    "phrases": [
      "what do you do",
      "what is your job",
      "why are you here"
    ],
    "answer": "I help OneDock visitors and members understand the platform, find features and work through common questions. Think of me as your friendly guide around OneDock.",
    "priority": 25
  }
];
const normalize=(s:string)=>s.toLowerCase().normalize("NFKD").replace(/[’']/g,"").replace(/[^a-z0-9\s]/g," ").replace(/\s+/g," ").trim();
export function matchChaseBatchA(message:string){const q=normalize(message);if(!q)return null;let best:{entry:ChaseKnowledgeEntry;score:number}|null=null;for(const entry of chaseBatchA){for(const phrase of entry.phrases){const p=normalize(phrase);let score=0;if(q===p)score=100+p.length/100;else if(q.startsWith(p+" ")||q.endsWith(" "+p)||q.includes(" "+p+" "))score=65+p.length/100;else if(p.length>=9&&p.includes(q))score=25+q.length/100;if(score&&(!best||score>best.score||score===best.score&&entry.priority<best.entry.priority))best={entry,score};}}return best&&best.score>=25?best.entry:null;}
