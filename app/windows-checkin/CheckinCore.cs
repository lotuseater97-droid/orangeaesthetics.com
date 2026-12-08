// Disposable demo only; no global keyboard input, browser automation, or real patient data.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Ports;
using System.Management;
using System.Net;
using System.Net.Cache;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

namespace OrangeCheckin {
 internal static class Rules {
  internal static readonly Regex Code=new Regex(@"\Aoa1_[A-Za-z0-9_-]{43}\z",RegexOptions.CultureInvariant);
  internal static readonly Regex Key=new Regex(@"\Aoas1_[A-Za-z0-9_-]{43}\z",RegexOptions.CultureInvariant);
  internal static readonly Regex Port=new Regex(@"\ACOM[1-9][0-9]{0,3}\z",RegexOptions.CultureInvariant|RegexOptions.IgnoreCase);
  internal static bool UsbId(string id) {
   return !String.IsNullOrWhiteSpace(id)&&id.Length<=512&&(id.StartsWith(@"USB\",StringComparison.OrdinalIgnoreCase)||id.StartsWith(@"FTDIBUS\",StringComparison.OrdinalIgnoreCase));
  }
 }
 internal sealed class FrameParser {
  private readonly StringBuilder frame=new StringBuilder(47);
  private bool discard;
  internal string Feed(byte b) {
   if(b==13||b==10) {
    string value=!discard&&frame.Length==47?frame.ToString():null;
    Reset();
    return value!=null&&Rules.Code.IsMatch(value)?value:null;
   }
   if(discard)return null;
   if(b<32||b>126||frame.Length>=47){frame.Clear();discard=true;return null;}
   frame.Append((char)b);return null;
  }
  internal void Reset(){frame.Clear();discard=false;}
 }
 internal sealed class Device {
  public string PortName,Instance,Label;
  public override string ToString(){return Label;}
 }
 internal static class Devices {
  internal static List<Device> List() {
   var result=new List<Device>();
   using(var search=new ManagementObjectSearcher("SELECT Name,PNPDeviceID FROM Win32_PnPEntity"))
   using(var objects=search.Get())
   foreach(ManagementObject obj in objects)using(obj) {
    string name=Convert.ToString(obj["Name"]),id=Convert.ToString(obj["PNPDeviceID"]);
    var match=Regex.Match(name??"",@"\((COM[1-9][0-9]{0,3})\)\s*$",RegexOptions.IgnoreCase);
    if(match.Success&&Rules.UsbId(id))result.Add(new Device{PortName=match.Groups[1].Value.ToUpperInvariant(),Instance=id,Label=name});
   }
   return result;
  }
  internal static bool Paired(Config c) {
   try {
    var matches=List().FindAll(d=>String.Equals(d.PortName,c.PortName,StringComparison.OrdinalIgnoreCase));
    return matches.Count==1&&String.Equals(matches[0].Instance,c.Instance,StringComparison.OrdinalIgnoreCase);
   }catch{return false;}
  }
 }
 public sealed class Config {
  public string PortName{get;set;}
  public string Instance{get;set;}
  public int Baud{get;set;}
  public int ApiPort{get;set;}
  public string StationKey{get;set;}
  internal void Validate(){
   if(!Rules.Port.IsMatch(PortName??"")||!Rules.UsbId(Instance)||Array.IndexOf(new[]{9600,19200,38400,57600,115200},Baud)<0||ApiPort<1024||ApiPort>65535||!Rules.Key.IsMatch(StationKey??""))throw new InvalidDataException("Invalid demo settings");
  }
 }
 internal static class Settings {
  private static string PathName {get{return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"OrangeAesthetics","CheckinDemo","settings.dpapi");}}
  internal static Config Load(){
   if(!File.Exists(PathName))return null;
   byte[] raw=null;
   try {
    var info=new FileInfo(PathName);if(info.Length>16384)throw new InvalidDataException();
    raw=ProtectedData.Unprotect(File.ReadAllBytes(PathName),null,DataProtectionScope.CurrentUser);
    var cfg=new JavaScriptSerializer().Deserialize<Config>(Encoding.UTF8.GetString(raw));cfg.Validate();return cfg;
   }finally{if(raw!=null)Array.Clear(raw,0,raw.Length);}
  }
  internal static void Save(Config cfg){
   cfg.Validate();
   string path=PathName,dir=Path.GetDirectoryName(path);
   Directory.CreateDirectory(dir);
   byte[] raw=Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(cfg));
   string temp=Path.Combine(dir,Guid.NewGuid().ToString("N")+".tmp");
   try{
    byte[] enc=ProtectedData.Protect(raw,null,DataProtectionScope.CurrentUser);
    using(var file=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){file.Write(enc,0,enc.Length);file.Flush(true);}
    if(File.Exists(path))File.Replace(temp,path,null);else File.Move(temp,path);
   }finally{Array.Clear(raw,0,raw.Length);if(File.Exists(temp))File.Delete(temp);}
  }
 }
 internal enum Outcome { Recorded, Rejected, AuthorizationRequired, Unknown, Invalid }
 internal sealed class ArrivalClient {
  private readonly Config config;
  internal ArrivalClient(Config config){config.Validate();this.config=config;}
  internal Outcome Send(string code){
   if(!Rules.Code.IsMatch(code??""))return Outcome.Invalid;
   try{
    // Literal loopback only; no configurable host, redirect, proxy or browser cookie.
    var request=(HttpWebRequest)WebRequest.Create("http://127.0.0.1:"+config.ApiPort+"/api/demo-station/check-in");
    request.Method="POST";request.ContentType="application/json";request.Accept="application/json";
    request.Proxy=null;request.AllowAutoRedirect=false;request.KeepAlive=false;
    request.Timeout=4000;request.ReadWriteTimeout=3000;request.MaximumResponseHeadersLength=8;
    request.CachePolicy=new RequestCachePolicy(RequestCacheLevel.NoCacheNoStore);
    request.ServicePoint.Expect100Continue=false;
    request.Headers[HttpRequestHeader.Authorization]="Bearer "+config.StationKey;
    byte[] body=Encoding.ASCII.GetBytes("{\"token\":\""+code+"\"}");
    request.ContentLength=body.Length;
    try{using(var output=request.GetRequestStream())output.Write(body,0,body.Length);}
    finally{Array.Clear(body,0,body.Length);}
    using(var response=(HttpWebResponse)request.GetResponse()){
     if(response.StatusCode!=HttpStatusCode.OK||response.ContentType==null||!response.ContentType.StartsWith("application/json",StringComparison.OrdinalIgnoreCase))return Outcome.Unknown;
     using(var input=response.GetResponseStream())using(var memory=new MemoryStream()){
      byte[] buf=new byte[512];int n;
      while((n=input.Read(buf,0,buf.Length))>0){if(memory.Length+n>4096)return Outcome.Unknown;memory.Write(buf,0,n);}
      var ser=new JavaScriptSerializer{MaxJsonLength=4096,RecursionLimit=8};
      var root=ser.DeserializeObject(Encoding.UTF8.GetString(memory.ToArray())) as Dictionary<string,object>;
      object mode,arrival;
      if(root==null||root.Count!=2||!root.TryGetValue("synthetic",out mode)||!Boolean.True.Equals(mode)||!root.TryGetValue("arrival",out arrival))return Outcome.Unknown;
      var value=arrival as Dictionary<string,object>;
      return value!=null&&value.Count==5&&Equal(value,"status","recorded")&&Equal(value,"identity_verified",false)&&Equal(value,"eligibility_verified",false)&&Equal(value,"clinical_clearance","not_granted")&&Equal(value,"redemption","disabled")?Outcome.Recorded:Outcome.Unknown;
     }
    }
   }catch(WebException e){
    var response=e.Response as HttpWebResponse;
    if(response==null)return Outcome.Unknown;
    using(response){
     int status=(int)response.StatusCode;
     if(status==401||status==403)return Outcome.AuthorizationRequired;
     if(status==400||status==404||status==409||status==429)return Outcome.Rejected;
     return Outcome.Unknown;
    }
   }catch{return Outcome.Unknown;}
  }
  private static bool Equal(Dictionary<string,object> data,string name,object expected){object actual;return data.TryGetValue(name,out actual)&&expected.Equals(actual);}
 }
 internal sealed class Scanner {
  private readonly Config config;
  private readonly Action<string,bool> status;
  internal Scanner(Config config,Action<string,bool> status){config.Validate();this.config=config;this.status=status;}
  internal void Run(CancellationToken cancel){
   var client=new ArrivalClient(config);
   var parser=new FrameParser();
   bool authorizationBlocked=false;
   while(!cancel.IsCancellationRequested&&!authorizationBlocked){
    try{
     if(!Devices.Paired(config)){status("Waiting for paired USB serial scanner.",false);cancel.WaitHandle.WaitOne(2000);continue;}
     using(var port=new SerialPort(config.PortName,config.Baud,Parity.None,8,StopBits.One)){
      port.Handshake=Handshake.None;port.ReadTimeout=250;port.WriteTimeout=250;port.ReadBufferSize=4096;
      parser.Reset();port.Open();port.DiscardInBuffer();status("Scanner connected. Ready for a new code.",false);
      DateTime lastByte=DateTime.UtcNow;
      while(!cancel.IsCancellationRequested){
       int b;
       try{b=port.ReadByte();}catch(TimeoutException){if((DateTime.UtcNow-lastByte).TotalSeconds>2)parser.Reset();continue;}
       if(b<0)throw new IOException();
       if((DateTime.UtcNow-lastByte).TotalSeconds>2)parser.Reset();
       lastByte=DateTime.UtcNow;
       var code=parser.Feed((byte)b);
       if(code==null)continue;
       if(cancel.IsCancellationRequested)break;
       if(!Devices.Paired(config))throw new IOException("Paired device unavailable");
       var outcome=client.Send(code);code=null;parser.Reset();
       // Never queue or automatically resubmit scans received while a request is in flight.
       // Scanner beep means decode only; confirmation comes from the application.
       port.DiscardInBuffer();
       if(outcome==Outcome.Recorded)status("Arrival recorded. Staff must verify identity.",true);
       else if(outcome==Outcome.AuthorizationRequired){status("Station authorization expired or refused. Ask staff.",true);authorizationBlocked=true;break;}
       else if(outcome==Outcome.Rejected)status("Code not accepted. Ask staff for assistance.",true);
       else status("Arrival not confirmed. Check staff arrival list before rescanning.",true);
      }
     }
    }catch{if(!cancel.IsCancellationRequested)status("Scanner disconnected. Waiting for the paired device.",false);}
    finally{parser.Reset();}
    if(!authorizationBlocked&&!cancel.IsCancellationRequested)cancel.WaitHandle.WaitOne(1500);
   }
  }
 }
}
