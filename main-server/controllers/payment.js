/**
 * This file contains the payment class which is used to make payment 
 * 
 * 
 * Author: Uche Osuchukwu
 * Email: osuchukwuuche@outlook.com
 * Date: 04/03/2025
 */

const paystack = require('paystack')(process.env.PAYSTACK_TEST_SECRET_KEY);
const {CustomError} = require('../libraries/custom_errors')
const validator = require('validator');

class Payment {

    /**
     * create payment gateway with paystack.
     */
    static async initializePaymentWithPaystack(req, res, next){
        try{
            const {amount, plan,} = req.body;
            const user =  req.user;

            console.log('it is working....',user[0].last_name)

            const invalid_inputs = [];

            // check if amount is included in the req.body
            // const amountRegrex = /^
            if(!amount){
                invalid_inputs.push({
                    name: 'amount',
                    message: 'Amount must be included in payment details'
                })
            }

             // check if email is included in the req.body
            if(!user[0].email_address){
                invalid_inputs.push({
                    name: 'email',
                    message: 'Missing email field'
                })
            }

            if(!validator.isEmail(user[0].email_address)){
                invalid_inputs.push({
                    name: 'email',
                    message: 'Invalid email address'
                })
            }

            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

        if(user[0].email_address){
            const response = await paystack.transaction.initialize({
                // key:process.env.PAYSTACK_TEST_PUBLIC_KEY,
                key:process.env.PAYSTACK_TEST_PUBLIC_KEY,
                email:user[0].email_address,
                amount: amount * 100,
                metadata:{
                    plan:plan
                }
          });

          if(!response){
            console.log({response})
            throw new CustomError({
                message:'Something went wrong trying to initialize payment',
                status_code: 400,
                error_code: 1063,
                details: {}
            })
          }
          console.log({response})

          return res.status(200).json({
            status:'success',
            // paymentId:saveNewPayment._id,
            authorization_url: response.data.authorization_url
            // response
        });
        }

        }catch(error){
            next(error)
        }
    }

      /**
     * create payment gateway with stripe.
     */

      static async initializePaymentWithStripe(req, res, next){
        try{}catch(error){
            next(error)
        }
    }

}

module.exports = Payment;