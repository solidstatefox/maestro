"use client";
import {useEffect,useState} from "react";
import {Input} from "@/components/ui/input";
import {AlertDialog,AlertDialogContent,AlertDialogHeader,AlertDialogTitle,AlertDialogDescription,AlertDialogFooter,AlertDialogCancel,AlertDialogAction} from "@/components/ui/alert-dialog";
export function ConfirmAction({open,onClose,onConfirm,title,description,action="Delete",requireText}:{open:boolean;onClose:()=>void;onConfirm:()=>void;title:string;description:string;action?:string;requireText?:string}){
  const [typedText,setTypedText]=useState("");
  useEffect(()=>{if(!open)setTypedText("");},[open]);
  const confirmationValid=requireText===undefined||typedText===requireText;
  return <AlertDialog open={open} onOpenChange={value=>{if(!value)onClose();}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription>{description}</AlertDialogDescription></AlertDialogHeader>
    {requireText!==undefined&&<div className="space-y-1.5"><label htmlFor="confirm-action-required-text" className="text-sm font-medium">Type {requireText} to confirm</label><Input id="confirm-action-required-text" value={typedText} onChange={event=>setTypedText(event.currentTarget.value)} autoComplete="off" /></div>}
    <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={!confirmationValid} onClick={()=>{if(!open||!confirmationValid)return;onClose();onConfirm();}}>{action}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>;
}
