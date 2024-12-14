class Trigo {
  constructor(x, y){
    this.x = x;
    this.y = y;
    this.live = 0;
    this.type = "Trigo";
  }
  
  act(){
    this.live++;
    
    if(this.live == 16){
      setMap(this.x, this.y, "trigo-2");
      updateLook();
      return;
    }
    
    if(this.live == 30) {
      setMap(this.x, this.y, "trigo-3");
      updateLook();
      return;
    }
    
    if(this.live == 45){
      setMap(this.x, this.y, "trigo-4");
      this.death();
      updateLook();
      return;
    }
    
    if (getMap(this.x, this.y - 1) == "pasto" ||
      getMap(this.x, this.y - 1) == "tierra") return;
    
    setMap(this.x, this.y, "air");
    this.death();
    updateLook();
  }
  
  death(){
    blockData = deletProp(blockData, this.x + ":" + this.y);
  }
  
  static load(data){
    let obj = new Trigo(data.x, data.y);
    obj.live = data.live;
    return obj;
  }
}