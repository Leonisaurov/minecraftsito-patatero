// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyCQZCrzomHOFXdNi5hYwki6LLReybqBVus",
  authDomain: "minecraftsitopatatero.firebaseapp.com",
  projectId: "minecraftsitopatatero",
  storageBucket: "minecraftsitopatatero.appspot.com",
  messagingSenderId: "397357947859",
  appId: "1:397357947859:web:5835893c7357cbf3dbed26",
  measurementId: "G-KGWLSKD6JL"
};

const app = firebase.initializeApp(firebaseConfig);
const db = app.database();

let listMap = [];
let listCommand = [];

const loadMapsList = () => {
  listMap = [];
  db.ref("mundos").get().then((snapshot) => {
    if (snapshot.exists()) {
      let maps = snapshot.val();
      //console.log(maps);
      
      for(let map in maps){
        listMap.push(maps[map]);
      }
    } else {
      console.log("No data available");
    }
  }).catch((error) => {
    console.error(error);
  });
}

const loadCommandsList = () => {
  listCommand = [];
  db.ref("comandos").get().then((snapshot) => {
    if (snapshot.exists()) {
      let maps = snapshot.val();
      //console.log(maps);
      
      for(let map in maps){
        listCommand.push(maps[map]);
      }
    } else {
      console.log("No data available");
    }
  }).catch((error) => {
    console.error(error);
  });
}

