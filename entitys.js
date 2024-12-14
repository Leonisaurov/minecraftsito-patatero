class Tnt {
  constructor(x, y, pow){
    this.x = x;
    this.y = y;
    this.pow = pow;
    this.live = 0;
    this.type = "tnt"
    this.innerenci = "Tnt";
  }
  
  act(){
    this.live++;
    if(this.live % 2 == 0) this.type = "tnt-2";
    else this.type = "tnt-1";
    if(this.live >= 5){
      console.log(`Kabum! x:${this.x} y:${this.y}; ${this.pow}`)
      explode(this.x, this.y, this.pow);
      if(getMap(xPlayer, yPlayer - 1) == "air") gravity();
      this.death();
    }
  }
  
  death(){
    entitys.splice(entitys.indexOf(this), 1);
  }
  
  static load(data){
    let obj = new Tnt(data.x, data.y, data.pow);
    obj.live = data.live;
    obj.type = data.type;
    return obj;
  }
}

