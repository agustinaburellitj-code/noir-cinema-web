const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {runInNewContext}=require('node:vm');
const src=readFileSync(resolve(__dirname,'../app/static/js/candy_selection.js'),'utf8');
function fixture(){
 const control=(props={})=>({...props,handlers:{},addEventListener(n,fn){this.handlers[n]=fn;}});
 const count=control(),total=control();
 const cards=[{price:14800,checked:false,value:'1'},{price:6800,checked:true,value:'2'}].map(d=>{
   const choice=control({checked:d.checked}), quantity=control({value:d.value}), minus=control(),plus=control();
   return {dataset:{candyPrice:String(d.price)},choice,quantity,minus,plus,querySelector(q){return {'[data-candy-choice]':choice,'[data-candy-quantity]':quantity,'[data-candy-minus]':minus,'[data-candy-plus]':plus}[q];}};
 });
 const form={querySelector:q=>q.includes('count')?count:total,querySelectorAll:()=>cards};
 runInNewContext(src,{document:{getElementById:()=>form},window:{addEventListener(){}},Intl});
 return {count,total,cards};
}
test('restores selected quantities and computes subtotal using the actual product prices',()=>{
 const f=fixture();
 assert.match(f.count.textContent,/2 productos seleccionados/);
 assert.match(f.total.textContent,/13\.600/);
});
test('quantity steppers and native checkbox update the shared total',()=>{
 const f=fixture(),a=f.cards[0],b=f.cards[1];
 a.plus.handlers.click();
 assert.equal(a.choice.checked,true);assert.equal(a.quantity.value,2);
 assert.match(f.total.textContent,/43\.200/);
 b.choice.checked=false;b.choice.handlers.change();
 assert.match(f.total.textContent,/29\.600/);
 a.minus.handlers.click();assert.equal(a.quantity.value,1);assert.equal(a.minus.disabled,true);
 assert.match(f.total.textContent,/14\.800/);
});
