import React, { useEffect, useState } from "react";
import { Check, UtensilsCrossed, Plus, Pencil, Trash2 } from "lucide-react";
import "./MenuManagement.css";

import { uploadImage } from "../cloudinary/uploadImage";
import { db } from "../firebase/firebase";

import {
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  updateDoc,
  doc
} from "firebase/firestore";


// Prices are stored as numbers; older items may hold text such as "Rs. 1,800"
const parsePrice = (value) => Number(String(value ?? "").replace(/[^0-9.]/g, "").replace(/^\.+|\.+$/g, "")) || 0;

const MenuManagement = () => {


const emptyForm = {

name:"",
category:"",
description:"",
foodType:"",
allergens:[],
spice:"",
prepTime:"",
price:"",
status:"Available",
image:""

};



const categories = [

"Breakfast",
"Starter",
"Main Course",
"Fast Food",
"Dessert",
"Drinks"

];



const foodTypes = [

"Veg",
"Non-Veg",
"Vegan",
"Seafood",
"Beverage"

];



const allergyList = [

"Milk",
"Egg",
"Peanuts",
"Nuts",
"Gluten",
"Shellfish",
"Soy"

];





const [menuItems,setMenuItems] = useState([]);

const [formData,setFormData] = useState(emptyForm);

const [showForm,setShowForm] = useState(false);

const [editMode,setEditMode] = useState(false);

const [preview,setPreview] = useState("");

const [loading,setLoading] = useState(false);

const [success,setSuccess] = useState("");







// Load foods from Firebase

useEffect(()=>{

loadFoods();

},[]);






const loadFoods = async()=>{


try{


const snapshot = await getDocs(

collection(
db,
"menuItems"
)

);



const foods = snapshot.docs.map(item=>(

{

id:item.id,

...item.data()

}

));



setMenuItems(foods);



}

catch(error){

console.log(error);

}



};








// Input change

const handleChange=(e)=>{


setFormData({

...formData,

[e.target.name]:e.target.value

});


};








// Cloudinary upload

const handleImageUpload = async(e)=>{


const file=e.target.files[0];


if(!file)
return;



try{


setLoading(true);



const imageURL = await uploadImage(file);



setPreview(imageURL);



setFormData({

...formData,

image:imageURL

});



}

catch(error){

console.log(error);

alert(
"Image upload failed"
);


}

finally{


setLoading(false);


}



};









// Allergy selection

const handleAllergyChange=(item)=>{


let updated=[

...formData.allergens

];



if(updated.includes(item)){


updated = updated.filter(

x=>x!==item

);


}

else{


updated.push(item);


}



setFormData({

...formData,

allergens:updated

});



};









// Save food

const saveFood = async()=>{


try{


const price = parsePrice(formData.price);

if(!formData.name.trim() || price <= 0){


alert(
"Food name and a price above 0 are required"
);


return;


}


// Keep the document id out of the saved fields
const { id, ...fields } = formData;

const foodData = {

...fields,

name:formData.name.trim(),

price

};







if(editMode){



await updateDoc(

doc(

db,

"menuItems",

id

),

foodData

);



setSuccess(
"Food updated successfully"
);



}

else{



await addDoc(

collection(

db,

"menuItems"

),

{

...foodData,

createdAt:new Date()

}


);



setSuccess(
"Food added successfully"
);



}





await loadFoods();


resetForm();





setTimeout(()=>{


setSuccess("");

},3000);




}

catch(error){


console.log(error);


alert(
"Saving failed"
);



}



};









// Edit food

const editFood=(item)=>{


setFormData({

...emptyForm,

...item,

price:parsePrice(item.price) || ""

});


setPreview(item.image);


setEditMode(true);


setShowForm(true);


window.scrollTo({

top:0,

behavior:"smooth"

});



};









// Delete food

const deleteFood=async(id)=>{


const confirmDelete = window.confirm(

"Delete this food item?"

);



if(confirmDelete){



await deleteDoc(

doc(

db,

"menuItems",

id

)

);



setSuccess(

"Food deleted successfully"

);



loadFoods();



}



};









// Reset

const resetForm=()=>{


setFormData(emptyForm);

setPreview("");

setShowForm(false);

setEditMode(false);



};









return (

<div className="menu-management">





{
success &&

<div className="success-popup">

<div className="check">
<Check size={18} />
</div>

<p>
{success}
</p>


</div>

}





<div className="menu-header">


<div>

<h1>
<UtensilsCrossed size={22} aria-hidden="true" /> Hotel Menu Management
</h1>


<p>
Manage hotel restaurant foods
</p>


</div>




<button

className="add-btn"

onClick={()=>{


setFormData(emptyForm);

setEditMode(false);

setShowForm(true);


}}

>

<Plus size={16} aria-hidden="true" /> Add Food

</button>



</div>









{
showForm &&


<div className="food-form">


<h2>

{

editMode

?

<><Pencil size={18} aria-hidden="true" /> Edit Food</>

:

<><Plus size={18} aria-hidden="true" /> Add New Food</>

}


</h2>




<input

name="name"

placeholder="Food Name"

value={formData.name}

onChange={handleChange}

/>





<select

name="category"

value={formData.category}

onChange={handleChange}

>


<option>
Select Category
</option>


{

categories.map(item=>(

<option key={item}>
{item}
</option>

))

}


</select>







<textarea

name="description"

placeholder="Food Description"

value={formData.description}

onChange={handleChange}

/>






<select

name="foodType"

value={formData.foodType}

onChange={handleChange}

>


<option>
Select Food Type
</option>


{

foodTypes.map(item=>(

<option key={item}>
{item}
</option>

))

}


</select>






<h4>
Allergens
</h4>


<div className="allergy-container">


{

allergyList.map(item=>(


<label key={item}>


<input

type="checkbox"

checked={

formData.allergens.includes(item)

}

onChange={()=>handleAllergyChange(item)}

/>


{item}


</label>



))

}



</div>








<select

name="spice"

value={formData.spice}

onChange={handleChange}

>


<option>
Spice Level
</option>

<option>
Mild
</option>

<option>
Medium
</option>

<option>
Hot
</option>


</select>






<input

name="prepTime"

placeholder="Preparation Time"

value={formData.prepTime}

onChange={handleChange}

/>





<input

name="price"

type="number"

min="0"

step="0.01"

placeholder="Price (Rs.)"

value={formData.price}

onChange={handleChange}

/>





<label>
Food Image
</label>


<input

type="file"

accept="image/*"

onChange={handleImageUpload}

/>




{

loading &&

<p>
Uploading image...
</p>

}





{

preview &&

<img

src={preview}

className="preview-image"

alt="preview"

/>


}





<button

className="save-btn"

onClick={saveFood}

>

{

editMode

?

"Update Food"

:

"Add Food"

}

</button>





<button

className="cancel-btn"

onClick={resetForm}

>

Cancel

</button>






</div>



}









<table className="menu-table">


<thead>

<tr>

<th>
Image
</th>

<th>
Food
</th>

<th>
Type
</th>

<th>
Allergy
</th>

<th>
Price
</th>

<th>
Status
</th>

<th>
Action
</th>


</tr>

</thead>






<tbody>


{

menuItems.map(item=>(


<tr key={item.id}>


<td>


{

item.image &&

<img

src={item.image}

className="food-image"

alt={item.name}

/>


}



</td>





<td>

<b>
{item.name}
</b>

<br/>

{item.category}


</td>





<td>

{item.foodType}

</td>





<td>

{

item.allergens?.join(", ")

}


</td>





<td>

Rs. {parsePrice(item.price).toLocaleString()}

</td>





<td>

{item.status}

</td>






<td>


<button

className="edit-btn"

onClick={()=>editFood(item)}

>

<Pencil size={14} aria-hidden="true" /> Edit

</button>





<button

className="delete-btn"

onClick={()=>deleteFood(item.id)}

>

<Trash2 size={14} aria-hidden="true" /> Delete

</button>




</td>




</tr>



))

}



</tbody>




</table>






</div>


);



};


export default MenuManagement;