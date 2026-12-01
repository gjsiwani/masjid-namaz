(function(){
  function Layer(){ }
  function Map_(id){ this.el=document.getElementById(id); this.h={}; this._z=13; this._c=[0,0]; window.__lmap=this; this.log=[]; }
  Map_.prototype={
    setView:function(c,z){this._c=c;this._z=z;this.log.push(['setView',c,z]);return this;},
    getZoom:function(){return this._z;}, setZoomT:function(z){this._z=z;},
    getBounds:function(){var c=this._c;return {getSouth:function(){return c[0]-.01},getWest:function(){return c[1]-.01},getNorth:function(){return c[0]+.01},getEast:function(){return c[1]+.01}};},
    on:function(ev,fn){(this.h[ev]=this.h[ev]||[]).push(fn);return this;},
    fire:function(ev,d){(this.h[ev]||[]).forEach(function(f){f(d)});},
    invalidateSize:function(){this.log.push(['invalidate']);}, removeLayer:function(l){l._removed=true;}, closePopup:function(){this.log.push(['closePopup']);}
  };
  var L={};
  L.map=function(id){return new Map_(id)};
  L.tileLayer=function(u,o){return {url:u,opts:o,on:function(){return this},addTo:function(m){m._tile=this;return this}}};
  L.divIcon=function(o){return o};
  L.marker=function(ll,o){var m={_ll:{lat:ll[0],lng:ll[1]},opts:o,h:{},addTo:function(map){window.__marker=this;return this},on:function(ev,fn){this.h[ev]=fn;return this},setLatLng:function(l){this._ll={lat:l[0],lng:l[1]}},getLatLng:function(){return this._ll}};return m;};
  L.layerGroup=function(){return {layers:[],addTo:function(){window.__found=this;return this},clearLayers:function(){this.layers=[]}}};
  L.circleMarker=function(ll,o){return {ll:ll,bindPopup:function(n){this.pop=n;return this},addTo:function(g){g.layers.push(this);return this}}};
  window.L=L;
})();
