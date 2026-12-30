// 看信規則的測試：node tests/mail.test.js
// 信件全部是編出來的，不放任何真實的信、編號或地址
const fs=require('fs'),path=require('path'),A=require('assert');const R=path.join(__dirname,'..');
const G=new Function('PropertiesService',fs.readFileSync(R+'/gas/Code.gs','utf8')+';return {slimMail,splitFrom}')({getScriptProperties:()=>({getProperty:()=>'T'})});
const M=require(R+'/mail.js');let n=0;
const read=(subject,plain,html,x={})=>{const text=G.slimMail(subject,plain,()=>html||'');return text?M.parseMail({id:x.id||'m'+(++n),subject,text,from:x.from||'shop@example.jp',name:'テスト店',date:x.date||'2026-01-10T00:00:00Z'}):null};
const is=(r,w)=>{for(const k in w)A.deepStrictEqual(k==='items'?r&&r.items.map(i=>[i.name,i.price,i.qty]):r&&r[k],w[k],k+' '+JSON.stringify(r))};
const t=(name,f)=>{try{f();console.log('OK  '+name)}catch(e){console.log('BAD '+name+'\n    '+e.message.split('\n').slice(0,3).join(' '));process.exitCode=1}};
const ADDR='お届け先\n山田 花子 様\n〒100-0000\n東京都 千代田区 見本町1-2-3\nTEL 03-0000-0000\nhanako@example.com';

t('發送：編號在內文，兩件以上',()=>is(read('【見本ストア】発送のご案内','ご注文いただきました商品を発送いたしました。\n配送会社 ： Sagawa (JA)\n追跡番号 ： 111122223333\n・注文番号 ： 10001\n\nテスト缶バッジ（全5種） × 2\n\nテストぬいぐるみ × 1\n'+ADDR),{type:'shipped',orderNo:'10001',tracking:'111122223333',carrier:'佐川急便',items:[['テスト缶バッジ（全5種）',null,2],['テストぬいぐるみ',null,1]]}));
t('發送：「の発送が完了しました」',()=>is(read('注文番号 #20002 の発送が完了しました','ご注文番号 #20002\nあなたのご注文は配送中です\nテストマスコット × 1\nSagawa (JA) 追跡番号: 111122224444'),{type:'shipped',orderNo:'20002',tracking:'111122224444'}));
t('發送：商品只寫在網頁版，一項一個追蹤號',()=>is(read('ご注文発送のお知らせ（注文番号：30003）','ご注文を発送いたしました','<div>注文番号：30003</div><div>発送済みアイテム</div><p>見本札</p><p>種類：【赤】</p><p>金額： &yen;1,300</p><p>数量： 4</p><p>&yen;5,200</p><p>追跡番号：</p><p>4000-1111-2222</p><p>日本郵便</p><p>合計</p><p>&yen;5,200</p>'),{type:'shipped',orderNo:'30003',tracking:'400011112222',carrier:'日本郵便',items:[['見本札 赤',1300,4]],total:5200}));
t('發送：伝票番号在下一行、受付番号取最小',()=>is(read('出荷完了いたしました','▼出荷内容\n[　受付番号　]　7000002\n[　商品名　]　見本シール\n[注文点数]　12点\n[注文単価]　\\325\n\n[　受付番号　]　7000001\n[　商品名　]　見本クリップ\n[注文点数]　6点\n[注文単価]　\\100\n■配送業者\n福山通運\n■送り状番号\n12345678901'),{type:'shipped',orderNo:'7000001',tracking:'12345678901',carrier:'福山通運',items:[['見本シール',325,12],['見本クリップ',100,6]]}));
t('發送：「価格 円 x 個」',()=>is(read('製品発送のご案内','本日発送いたしました\n[受注番号] 123456-20260101-0000000001\n[商品]\n見本クリーム 30mL\n価格 1,160(円) x 2(個) = 2,320(円) (税込)\n合計 : 2,320\n[お荷物伝票番号] 222233334444\n[配送会社] ヤマト運輸'),{type:'shipped',orderNo:'123456-20260101-0000000001',tracking:'222233334444',carrier:'ヤマト運輸',items:[['見本クリーム 30mL',1160,2]]}));
t('發送：英數混合的注文ID',()=>is(read('【見本】商品が発送されました','注文ID：A1B2C3D4E5F6\n商品名：見本Tシャツ\n価格：¥3,300\n数量：2\nお問い合わせ伝票番号：333344445555\n佐川急便'),{type:'shipped',orderNo:'A1B2C3D4E5F6',tracking:'333344445555',items:[['見本Tシャツ',3300,2]]}));
t('下單：× 2 下面寫的是兩件合計，換回單價',()=>is(read('ご注文内容の確認（注文番号: 10001）','ご注文を承りました\nテスト缶バッジ（全5種） × 2\n¥990\nテストぬいぐるみ × 1\n¥2,200\n小計\n¥3,190\n合計\n¥4,190'),{type:'ordered',orderNo:'10001',subtotal:3190,items:[['テスト缶バッジ（全5種）',495,2],['テストぬいぐるみ',2200,1]]}));
t('下單：× 1 和價格中間夾尺寸',()=>is(read('ご注文ありがとうございます SAMPLE-123456','テストTシャツ スミクロ × 1\nXL\n¥4,180\n小計\n¥4,180'),{type:'ordered',orderNo:'SAMPLE-123456',items:[['テストTシャツ スミクロ',4180,1]]}));
t('下單：單價、數量分行',()=>is(read('ご注文確定のお知らせ（注文番号：40004）','商品名：見本ポーチ\n単価：￥1,100\n数量：３\n合計：￥3,300'),{type:'ordered',orderNo:'40004',total:3300,items:[['見本ポーチ',1100,3]]}));
t('延遲通知不算發送',()=>is(read('【見本】【 SAMPLE-123456】ご予約商品のお届け遅延および発送開始のお知らせ','【ご注文番号】SAMPLE-123456\n発送作業を進めております'),{type:'delay',orderNo:'SAMPLE-123456',tracking:''}));
t('取消',()=>is(read('ご注文キャンセルのお知らせ','ご注文番号：50005'),{type:'cancel',orderNo:'50005'}));
t('準備中不算發送',()=>A.notStrictEqual((read('ご注文の発送準備中です','ご注文番号：50006\nご注文ありがとうございます。商品を発送いたしましたら、ご連絡いたします。')||{}).type,'shipped'));
for(const [s,b] of [['128128 為您的代碼','您的驗證碼 128128'],['認証コードのお知らせ','注文番号：10001 認証コード 123456'],['【SD】年内最終出荷のお知らせ','年内の最終受付は12月25日まで。以降のご注文は1月6日より出荷'],['再入荷 1/5より発送開始','商品番号：12345678 大人気商品'],['カートに商品が残っています','テストマスコット\n数量: 1'],['情報漏えいのお詫び','注文・配送に関する情報（注文番号、追跡番号など）'],['チケット購入手続き完了のお知らせ','注文番号 67890123\nイベント名 見本'],['您的訂單已出貨','訂單編號：202601010001']])t('不能算：'+s,()=>A.strictEqual(read(s,b),null));
t('個人資料和登入連結不會交給帳本',()=>{const x=G.slimMail('ご注文ありがとうございます','山田 花子 様 ご注文の商品です\nご注文番号：10001\nhttps://example.jp/orders/1/authenticate?key=abc\n'+ADDR+'\n見本ポーチ × 1\n¥1,100\nVISA 下4桁0000',null);A.ok(!/山田|花子|〒|100-0000|千代田|見本町|0000-0000|@|authenticate|0000/.test(x),x);A.ok(/見本ポーチ/.test(x))});
t('只列同一家官網認不得的信',()=>{const f=n=>({id:n,date:'2026-01-10T00:00:00Z',name:'',subject:n});const r=M.readRaw({raw:[{...f('ご注文確認'),from:'a@order.shop-a.co.jp',text:'ご注文番号：10001'}],rest:[{...f('出荷について大切なお知らせ'),from:'b@shop-a.co.jp'},{...f('年内出荷のご案内'),from:'c@ad.example.com'}]});A.strictEqual(r.mails.length,1);A.deepStrictEqual(r.unknown.map(u=>u.subject),['出荷について大切なお知らせ'])});
const O=(no,items,x={})=>({id:'o'+no,type:'ordered',orderNo:no,from:'s@shop.example.jp',date:'2026-01-01',items,...x}),S=(id,items)=>({id,type:'shipped',orderNo:'',from:'d@shop.example.jp',date:'2026-01-05',tracking:'1',items}),I=(a,q)=>({name:a,qty:q});
t('沒編號的發送信：內容唯一才自動接',()=>{const a=[O('1',[I('あ',1)]),O('2',[I('い',1)]),S('s1',[I('い',1)])];A.strictEqual(M.joinLoose(a).length,0);A.strictEqual(a[2].orderNo,'2')});
t('沒編號的發送信：兩張內容一樣就留給人選',()=>{const a=[O('1',[I('あ',1)]),O('2',[I('あ',1)]),S('s1',[I('あ',1)])],p=M.joinLoose(a);A.strictEqual(a[2].orderNo,'');A.deepStrictEqual(p[0].like,['1','2']);A.strictEqual(M.joinLoose(a,{s1:'2'}).length,0);A.strictEqual(a[2].orderNo,'2')});
