"use client";
import {AlertDialog,AlertDialogContent,AlertDialogHeader,AlertDialogTitle,AlertDialogDescription,AlertDialogFooter,AlertDialogCancel,AlertDialogAction} from "@/components/ui/alert-dialog";
export function ConfirmAction({open,onClose,onConfirm,title,description,action="Delete"}:{open:boolean;onClose:()=>void;onConfirm:()=>void;title:string;description:string;action?:string}){
  return <AlertDialog open={open} onOpenChange={value=>{if(!value)onClose();}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription>{description}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={()=>{if(!open)return;onClose();onConfirm();}}>{action}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>;
}
