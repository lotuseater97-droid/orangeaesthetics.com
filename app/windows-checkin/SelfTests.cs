using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading.Tasks;

namespace OrangeCheckin {
 internal static class SelfTests {
  private static void Check(bool value,string message){if(!value)throw new Exception(message);}
  private static string Feed(FrameParser parser,string input){
   string result=null;
   foreach(byte b in Encoding.ASCII.GetBytes(input)){var next=parser.Feed(b);if(next!=null){Check(result==null,"More than one frame");result=next;}}
   return result;
  }
  private static Config Cfg(int port){return new Config{PortName="COM9",Instance=@"USB\VID_0000&PID_0000\FIXTURE",Baud=9600,ApiPort=port,StationKey="oas1_"+new string('K',43)};}
  private static Outcome Http(int status,string body,string code){
   var listener=new TcpListener(IPAddress.Loopback,0);listener.Start();
   int port=((IPEndPoint)listener.LocalEndpoint).Port;
   var mock=Task.Run(()=>{
    using(var socket=listener.AcceptTcpClient())using(var stream=socket.GetStream()){
     socket.ReceiveTimeout=5000;socket.SendTimeout=5000;
     var reader=new StreamReader(stream,Encoding.ASCII,false,1024,true);
     Check(reader.ReadLine()=="POST /api/demo-station/check-in HTTP/1.1","Unexpected destination");
     string line;int length=0;bool auth=false;
     while((line=reader.ReadLine())!=null&&line.Length>0){
      if(line.StartsWith("Authorization:",StringComparison.OrdinalIgnoreCase))auth=line.Trim().EndsWith(Cfg(port).StationKey,StringComparison.Ordinal);
      if(line.StartsWith("Content-Length:",StringComparison.OrdinalIgnoreCase))length=Int32.Parse(line.Substring(15).Trim());
      Check(!line.StartsWith("Cookie:",StringComparison.OrdinalIgnoreCase),"Unexpected cookie");
     }
     Check(auth&&length>0&&length<256,"Missing scoped request");
     char[] chars=new char[length];Check(reader.ReadBlock(chars,0,length)==length,"Incomplete body");
     Check(new string(chars)=="{\"token\":\""+code+"\"}","Unexpected payload");
     byte[] bytes=Encoding.UTF8.GetBytes(body);
     string head="HTTP/1.1 "+status+" Fixture\r\nContent-Type: application/json\r\nContent-Length: "+bytes.Length+"\r\nConnection: close\r\n"+(status==302?"Location: http://127.0.0.1:1/never\r\n":"")+"\r\n";
     byte[] header=Encoding.ASCII.GetBytes(head);stream.Write(header,0,header.Length);stream.Write(bytes,0,bytes.Length);stream.Flush();
    }
   });
   try{var answer=new ArrivalClient(Cfg(port)).Send(code);Check(mock.Wait(7000),"Fixture request timeout");return answer;}
   finally{listener.Stop();}
  }
  internal static int Main(){
   try{
    var parser=new FrameParser();string code="oa1_"+new string('A',41)+"-_";
    Check(Feed(parser,code.Substring(0,10))==null,"Partial frame accepted");
    Check(Feed(parser,code.Substring(10)+"\r\n")==code,"CRLF chunk roundtrip failed");
    Check(Feed(parser,"https://example.invalid\r")==null,"URL accepted");
    Check(Feed(parser,new string('X',500)+code+"\r")==null,"Oversized frame accepted");
    Check(Feed(parser,code+"\n")==code,"Overflow recovery failed");
    Check(Feed(parser,code.Substring(0,10))==null,"Partial accepted");parser.Reset();
    Check(Feed(parser,code.Substring(10)+"\r")==null,"Reconnect retained partial");
    Check(Feed(parser,code+"\r")==code,"Manual CR frame failed");
    Check(new ArrivalClient(Cfg(8789)).Send("not-a-code")==Outcome.Invalid,"Invalid scan submitted");
    string good="{\"synthetic\":true,\"arrival\":{\"status\":\"recorded\",\"identity_verified\":false,\"eligibility_verified\":false,\"clinical_clearance\":\"not_granted\",\"redemption\":\"disabled\"}}";
    Check(Http(200,good,code)==Outcome.Recorded,"Valid confirmation rejected");
    Check(Http(200,"{\"synthetic\":false}",code)==Outcome.Unknown,"Non-demo response accepted");
    Check(Http(200,good.Replace("\"recorded\"","\"scanned\""),code)==Outcome.Unknown,"Wrong status accepted");
    Check(Http(401,"{}",code)==Outcome.AuthorizationRequired,"Expired credential not handled");
    Check(Http(404,"{}",code)==Outcome.Rejected,"Invalid/replay not handled");
    Check(Http(503,"{}",code)==Outcome.Unknown,"Ambiguous failure misreported");
    Check(Http(302,"{}",code)==Outcome.Unknown,"Redirect accepted");
    Check(Http(200,new string('X',5000),code)==Outcome.Unknown,"Oversized response accepted");
    var sample=Encoding.UTF8.GetBytes("invented credential");
    var encrypted=System.Security.Cryptography.ProtectedData.Protect(sample,null,System.Security.Cryptography.DataProtectionScope.CurrentUser);
    var decoded=System.Security.Cryptography.ProtectedData.Unprotect(encrypted,null,System.Security.Cryptography.DataProtectionScope.CurrentUser);
    Check(Encoding.UTF8.GetString(decoded)=="invented credential","DPAPI roundtrip failed");
    Console.WriteLine("Windows check-in: bounded serial frames, loopback HTTP, generic confirmation, denial/unknown outcomes, redirect rejection and DPAPI passed.");
    return 0;
   }catch{Console.Error.WriteLine("Windows check-in self-test failed.");return 1;}
  }
 }
}
